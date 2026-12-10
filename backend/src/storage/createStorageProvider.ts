import type { AppConfig } from '../config.js';
import { LocalPrivateStorage } from './localPrivateStorage.js';
import { S3PrivateStorage } from './s3PrivateStorage.js';
import type { StorageProvider } from './storageProvider.js';

export function createStorageProvider(cfg: AppConfig): StorageProvider {
  if (cfg.storageProvider === 's3') {
    if (!cfg.s3.bucket || !cfg.s3.accessKeyId || !cfg.s3.secretAccessKey) {
      throw new Error('Missing S3 configuration for private storage');
    }
    return new S3PrivateStorage({
      bucket: cfg.s3.bucket,
      region: cfg.s3.region,
      endpoint: cfg.s3.endpoint,
      accessKeyId: cfg.s3.accessKeyId,
      secretAccessKey: cfg.s3.secretAccessKey,
      forcePathStyle: cfg.s3.forcePathStyle,
    });
  }
  return new LocalPrivateStorage(cfg.storageLocalDir);
}
