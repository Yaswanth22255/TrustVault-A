import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import type { Readable } from 'node:stream';
import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import type { StorageProvider } from './storageProvider.js';

export interface S3StorageConfig {
  bucket: string;
  region: string;
  endpoint?: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle?: boolean;
}

interface AwsSdkErrorShape {
  name?: string;
  message?: string;
  Code?: string;
  code?: string;
  $metadata?: {
    httpStatusCode?: number;
    requestId?: string;
    extendedRequestId?: string;
  };
}

function validateS3EndpointForClient(rawEndpoint: string | undefined): string | undefined {
  if (rawEndpoint === undefined) {
    return undefined;
  }
  const trimmed = rawEndpoint.trim();
  if (!trimmed) {
    throw new Error('S3 endpoint cannot be empty when specified');
  }
  const normalized = trimmed.replace(/\/+$/, '');
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new Error(`Invalid S3 endpoint URL (must include https:// scheme): ${trimmed}`);
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`S3 endpoint URL must use http:// or https:// scheme: ${trimmed}`);
  }
  if (parsed.username || parsed.password || parsed.origin !== normalized) {
    throw new Error(`S3 endpoint URL must be a clean origin without credentials, path, or query: ${trimmed}`);
  }
  return parsed.origin;
}

export class S3PrivateStorage implements StorageProvider {
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly accessKeyId: string;
  private readonly secretAccessKey: string;

  constructor(cfg: S3StorageConfig) {
    const bucket = cfg.bucket.trim();
    const region = cfg.region.trim();
    const accessKeyId = cfg.accessKeyId.trim();
    const secretAccessKey = cfg.secretAccessKey.trim();

    if (!bucket || !region || !accessKeyId || !secretAccessKey) {
      throw new Error('Incomplete S3 storage configuration');
    }

    const endpoint = validateS3EndpointForClient(cfg.endpoint);

    this.bucket = bucket;
    this.accessKeyId = accessKeyId;
    this.secretAccessKey = secretAccessKey;
    this.client = new S3Client({
      region,
      endpoint,
      forcePathStyle: cfg.forcePathStyle ?? false,
      // Backblaze B2 S3-compatible endpoints reject SDK v3.729+ default flexible CRC32 checksum headers unless set to WHEN_REQUIRED
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
      credentials: {
        accessKeyId,
        secretAccessKey,
      },
    });
  }

  private sanitizeMessage(raw: string): string {
    return raw
      .split(this.secretAccessKey).join('[REDACTED]')
      .split(this.accessKeyId).join('[REDACTED]');
  }

  private handleS3Error(operation: string, storageKey: string, err: unknown): never {
    const awsErr = (err && typeof err === 'object' ? err : {}) as AwsSdkErrorShape;
    const rawMessage = err instanceof Error ? err.message : String(err);
    logger.error('S3 storage operation failed', {
      operation,
      bucket: this.bucket,
      storageKey,
      errorName: awsErr.name ?? (err instanceof Error ? err.name : 'UnknownError'),
      errorCode: awsErr.Code ?? awsErr.code ?? undefined,
      httpStatusCode: awsErr.$metadata?.httpStatusCode,
      requestId: awsErr.$metadata?.requestId,
      message: this.sanitizeMessage(rawMessage),
    });
    throw new AppError(502, 'STORAGE_ERROR', 'Private storage operation failed', true);
  }

  async putObject(storageKey: string, data: Buffer, contentType: string): Promise<void> {
    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: storageKey,
          Body: data,
          ContentType: contentType,
        }),
      );
    } catch (err) {
      this.handleS3Error('putObject', storageKey, err);
    }
  }

  async getObjectStream(storageKey: string): Promise<Readable> {
    try {
      const res = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: storageKey,
        }),
      );
      if (!res.Body) {
        throw new Error('Object body is empty');
      }
      return res.Body as Readable;
    } catch (err) {
      this.handleS3Error('getObjectStream', storageKey, err);
    }
  }

  async getObjectBuffer(storageKey: string): Promise<Buffer> {
    const stream = await this.getObjectStream(storageKey);
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  }

  async deleteObject(storageKey: string): Promise<void> {
    try {
      await this.client.send(
        new DeleteObjectCommand({
          Bucket: this.bucket,
          Key: storageKey,
        }),
      );
    } catch (err) {
      this.handleS3Error('deleteObject', storageKey, err);
    }
  }

  async exists(storageKey: string): Promise<boolean> {
    try {
      await this.client.send(
        new HeadObjectCommand({
          Bucket: this.bucket,
          Key: storageKey,
        }),
      );
      return true;
    } catch {
      return false;
    }
  }
}
