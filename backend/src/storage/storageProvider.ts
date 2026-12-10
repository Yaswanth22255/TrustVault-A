import type { Readable } from 'node:stream';

export interface StorageProvider {
  putObject(storageKey: string, data: Buffer, contentType: string): Promise<void>;
  getObjectStream(storageKey: string): Promise<Readable>;
  getObjectBuffer(storageKey: string): Promise<Buffer>;
  deleteObject(storageKey: string): Promise<void>;
  exists(storageKey: string): Promise<boolean>;
}
