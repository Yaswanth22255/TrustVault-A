import { Readable } from 'node:stream';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { runMigrations } from '../../src/db/migrate.js';
import { PgliteDatabase } from '../../src/db/pgliteDatabase.js';
import { createStorageProvider } from '../../src/storage/createStorageProvider.js';
import { S3PrivateStorage } from '../../src/storage/s3PrivateStorage.js';
import { AppError } from '../../src/utils/errors.js';
import { logger } from '../../src/utils/logger.js';

const VALID_S3_PROD_ENV = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgres://trustvault_app:secret@db.internal:5432/trustvault?sslmode=require',
  APP_ORIGIN: 'https://trustvault.example.com',
  CORS_ALLOWED_ORIGINS: 'https://trustvault.example.com',
  COOKIE_SECURE: 'true',
  COOKIE_SAME_SITE: 'lax',
  STORAGE_PROVIDER: 's3',
  S3_BUCKET: 'trustvault-private-bucket',
  S3_REGION: 'eu-central-003',
  S3_ENDPOINT: 'https://s3.eu-central-003.backblazeb2.com',
  S3_ACCESS_KEY_ID: 'test-b2-key-id-0001',
  S3_SECRET_ACCESS_KEY: 'test-b2-secret-key-super-sensitive',
  S3_FORCE_PATH_STYLE: 'true',
};

describe('PROD-P2-01 — S3 / Backblaze B2 Configuration Validation & Storage Resilience', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('parses valid Backblaze B2 configuration and normalizes optional trailing slash', () => {
    const cfg = loadConfig(VALID_S3_PROD_ENV);
    expect(cfg.storageProvider).toBe('s3');
    expect(cfg.s3).toEqual({
      bucket: 'trustvault-private-bucket',
      region: 'eu-central-003',
      endpoint: 'https://s3.eu-central-003.backblazeb2.com',
      accessKeyId: 'test-b2-key-id-0001',
      secretAccessKey: 'test-b2-secret-key-super-sensitive',
      forcePathStyle: true,
    });

    const cfgTrailingSlash = loadConfig({
      ...VALID_S3_PROD_ENV,
      S3_ENDPOINT: '  https://s3.eu-central-003.backblazeb2.com/  ',
      S3_FORCE_PATH_STYLE: 'false',
    });
    expect(cfgTrailingSlash.s3.endpoint).toBe('https://s3.eu-central-003.backblazeb2.com');
    expect(cfgTrailingSlash.s3.forcePathStyle).toBe(false);
  });

  it('rejects S3_ENDPOINT without HTTPS scheme, missing endpoint, or invalid URLs', () => {
    expect(() =>
      loadConfig({
        ...VALID_S3_PROD_ENV,
        S3_ENDPOINT: 's3.eu-central-003.backblazeb2.com',
      }),
    ).toThrow(/S3_ENDPOINT is not a valid URL \(must include https:\/\/ scheme\)/i);

    expect(() =>
      loadConfig({
        ...VALID_S3_PROD_ENV,
        S3_ENDPOINT: 'http://s3.eu-central-003.backblazeb2.com',
      }),
    ).toThrow(/S3_ENDPOINT must use https:\/\/ scheme/i);

    expect(() =>
      loadConfig({
        ...VALID_S3_PROD_ENV,
        NODE_ENV: 'test',
        COOKIE_SECURE: 'false',
        S3_ENDPOINT: 'http://s3.eu-central-003.backblazeb2.com',
      }),
    ).toThrow(/S3_ENDPOINT must use https:\/\/ scheme/i);

    expect(() =>
      loadConfig({
        ...VALID_S3_PROD_ENV,
        S3_ENDPOINT: undefined,
      }),
    ).toThrow(/S3_ENDPOINT is required/i);

    expect(() =>
      loadConfig({
        ...VALID_S3_PROD_ENV,
        S3_ENDPOINT: '   ',
      }),
    ).toThrow(/S3_ENDPOINT is required/i);

    expect(() =>
      loadConfig({
        ...VALID_S3_PROD_ENV,
        S3_ENDPOINT: 'not a valid url',
      }),
    ).toThrow(/S3_ENDPOINT/i);

    expect(() =>
      loadConfig({
        ...VALID_S3_PROD_ENV,
        S3_ENDPOINT: 'https://s3.eu-central-003.backblazeb2.com/some-path',
      }),
    ).toThrow(/clean base endpoint origin/i);

    expect(() =>
      loadConfig({
        ...VALID_S3_PROD_ENV,
        S3_ENDPOINT: 'https://user:pass@s3.eu-central-003.backblazeb2.com',
      }),
    ).toThrow(/embedded credentials/i);
  });

  it('rejects Backblaze B2 region mismatches such as default S3_REGION=auto', () => {
    expect(() =>
      loadConfig({
        ...VALID_S3_PROD_ENV,
        S3_REGION: 'auto',
      }),
    ).toThrow(/S3_REGION \(auto\) must match Backblaze B2 endpoint region \(eu-central-003\)/i);
  });

  it('validates endpoint directly in S3PrivateStorage constructor and configures checksum compatibility', async () => {
    expect(
      () =>
        new S3PrivateStorage({
          bucket: 'trustvault-private-bucket',
          region: 'eu-central-003',
          endpoint: 's3.eu-central-003.backblazeb2.com',
          accessKeyId: 'key',
          secretAccessKey: 'secret',
          forcePathStyle: true,
        }),
    ).toThrow(/Invalid S3 endpoint URL/i);

    const cfg = loadConfig(VALID_S3_PROD_ENV);
    const storage = createStorageProvider(cfg) as S3PrivateStorage;
    expect(storage).toBeInstanceOf(S3PrivateStorage);

    const client = (storage as unknown as { client: S3Client }).client;
    expect(client.config.forcePathStyle).toBe(true);
    expect(await client.config.region()).toBe('eu-central-003');
    expect(await client.config.requestChecksumCalculation()).toBe('WHEN_REQUIRED');
    expect(await client.config.responseChecksumValidation()).toBe('WHEN_REQUIRED');
    const resolvedEndpoint = await client.config.endpoint?.();
    expect(resolvedEndpoint?.protocol).toBe('https:');
    expect(resolvedEndpoint?.hostname).toBe('s3.eu-central-003.backblazeb2.com');
  });

  it('sends expected PutObject/GetObject/DeleteObject commands and sanitizes S3 error logs', async () => {
    const cfg = loadConfig(VALID_S3_PROD_ENV);
    const storage = createStorageProvider(cfg);

    const sendSpy = vi.spyOn(S3Client.prototype, 'send').mockImplementation(async (command: unknown) => {
      if (command instanceof PutObjectCommand) {
        expect(command.input.Bucket).toBe('trustvault-private-bucket');
        expect(command.input.Key).toBe('u1/d1/file.bin');
        expect(command.input.ContentType).toBe('text/plain');
        expect((command.input as { ACL?: unknown }).ACL).toBeUndefined();
        return {} as never;
      }
      if (command instanceof GetObjectCommand) {
        return { Body: Readable.from([Buffer.from('hello-b2')]) } as never;
      }
      if (command instanceof DeleteObjectCommand) {
        return {} as never;
      }
      return {} as never;
    });

    await storage.putObject('u1/d1/file.bin', Buffer.from('hello-b2'), 'text/plain');
    const loaded = await storage.getObjectBuffer('u1/d1/file.bin');
    expect(loaded.toString('utf8')).toBe('hello-b2');
    await storage.deleteObject('u1/d1/file.bin');
    expect(sendSpy).toHaveBeenCalledTimes(3);

    const errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    const secretLeakingSdkError = Object.assign(
      new Error(`AccessDenied using key ${VALID_S3_PROD_ENV.S3_SECRET_ACCESS_KEY} and ${VALID_S3_PROD_ENV.S3_ACCESS_KEY_ID}`),
      {
        name: 'AccessDenied',
        Code: 'AccessDenied',
        $metadata: { httpStatusCode: 403, requestId: 'req-b2-403' },
      },
    );
    sendSpy.mockRejectedValueOnce(secretLeakingSdkError as never);

    let thrown: unknown;
    try {
      await storage.putObject('u1/d1/fail.bin', Buffer.from('x'), 'text/plain');
    } catch (err) {
      thrown = err;
    }

    expect(thrown).toBeInstanceOf(AppError);
    expect((thrown as AppError).statusCode).toBe(502);
    expect((thrown as AppError).code).toBe('STORAGE_ERROR');
    expect(JSON.stringify(thrown)).not.toContain(VALID_S3_PROD_ENV.S3_SECRET_ACCESS_KEY);
    expect(errorSpy).toHaveBeenCalledWith(
      'S3 storage operation failed',
      expect.objectContaining({
        operation: 'putObject',
        bucket: 'trustvault-private-bucket',
        storageKey: 'u1/d1/fail.bin',
        errorName: 'AccessDenied',
        errorCode: 'AccessDenied',
        httpStatusCode: 403,
        requestId: 'req-b2-403',
      }),
    );
    const loggedMeta = JSON.stringify(errorSpy.mock.calls[0]?.[1] ?? {});
    expect(loggedMeta).not.toContain(VALID_S3_PROD_ENV.S3_SECRET_ACCESS_KEY);
    expect(loggedMeta).not.toContain(VALID_S3_PROD_ENV.S3_ACCESS_KEY_ID);
  });

  it('handles HTTP POST /api/documents upload success and S3 failure without orphaned DB/audit records', async () => {
    process.env.NODE_ENV = 'test';
    process.env.DISABLE_RATE_LIMIT_FOR_TESTS = 'true';

    const cfg = loadConfig({
      ...VALID_S3_PROD_ENV,
      NODE_ENV: 'test',
      COOKIE_SECURE: 'false',
      SERVE_FRONTEND: 'false',
      APP_ORIGIN: 'http://localhost:5173',
      CORS_ALLOWED_ORIGINS: 'http://localhost:5173',
    });

    const db = new PgliteDatabase();
    await runMigrations(db);
    const storage = createStorageProvider(cfg);
    const app = createApp({ config: cfg, db, storage });

    try {
      const reg = await request(app).post('/api/auth/register').send({
        email: 's3-upload-tester@trustvault.test',
        displayName: 'S3 Upload Tester',
        password: 'StrongPassword!2026',
      });
      expect(reg.status).toBe(201);

      const login = await request(app).post('/api/auth/login').send({
        email: 's3-upload-tester@trustvault.test',
        password: 'StrongPassword!2026',
      });
      expect(login.status).toBe(200);
      const cookie = login.headers['set-cookie'];
      const csrf = login.body.csrfToken as string;

      const sendSpy = vi.spyOn(S3Client.prototype, 'send');
      sendSpy.mockResolvedValueOnce({} as never);

      const okRes = await request(app)
        .post('/api/documents')
        .set('Cookie', cookie)
        .set('x-csrf-token', csrf)
        .attach('file', Buffer.from('%PDF-1.4\n%synthetic\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n'), {
          filename: 'synthetic.pdf',
          contentType: 'application/pdf',
        });

      expect(okRes.status).toBe(201);
      expect(okRes.body.document.originalFilename).toBe('synthetic.pdf');

      const docsAfterSuccess = await db.query<{ count: string | number }>('SELECT COUNT(*) AS count FROM documents');
      expect(Number(docsAfterSuccess.rows[0]?.count)).toBe(1);

      sendSpy.mockRejectedValueOnce(new TypeError('Invalid URL') as never);

      const failRes = await request(app)
        .post('/api/documents')
        .set('Cookie', cookie)
        .set('x-csrf-token', csrf)
        .attach('file', Buffer.from('TrustVault synthetic text content\n'), {
          filename: 'synthetic.txt',
          contentType: 'text/plain',
        });

      expect(failRes.status).toBe(502);
      expect(failRes.body.error.code).toBe('STORAGE_ERROR');
      expect(JSON.stringify(failRes.body)).not.toContain('Invalid URL');
      expect(JSON.stringify(failRes.body)).not.toContain(VALID_S3_PROD_ENV.S3_SECRET_ACCESS_KEY);

      const docsAfterFail = await db.query<{ count: string | number }>('SELECT COUNT(*) AS count FROM documents');
      expect(Number(docsAfterFail.rows[0]?.count)).toBe(1);

      const uploadAudits = await db.query<{ count: string | number }>(
        "SELECT COUNT(*) AS count FROM audit_events WHERE action = 'UPLOAD'",
      );
      expect(Number(uploadAudits.rows[0]?.count)).toBe(1);
    } finally {
      await db.close();
    }
  });
});
