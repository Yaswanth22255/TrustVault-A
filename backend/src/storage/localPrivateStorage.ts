import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import type { StorageProvider } from './storageProvider.js';

export class LocalPrivateStorage implements StorageProvider {
  private readonly rootDir: string;

  constructor(rootDir: string) {
    this.rootDir = path.resolve(rootDir);
  }

  private resolveSafePath(storageKey: string): string {
    const normalizedKey = storageKey.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!normalizedKey || normalizedKey.includes('..')) {
      throw new Error('Invalid storage key');
    }
    const target = path.resolve(this.rootDir, normalizedKey);
    if (target !== this.rootDir && !target.startsWith(this.rootDir + path.sep)) {
      throw new Error('Path traversal detected in storage key');
    }
    return target;
  }

  async putObject(storageKey: string, data: Buffer): Promise<void> {
    const filePath = this.resolveSafePath(storageKey);
    await fsp.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
    await fsp.writeFile(filePath, data, { mode: 0o600 });
  }

  async getObjectStream(storageKey: string): Promise<Readable> {
    const filePath = this.resolveSafePath(storageKey);
    await fsp.access(filePath, fs.constants.R_OK);
    return fs.createReadStream(filePath);
  }

  async getObjectBuffer(storageKey: string): Promise<Buffer> {
    const filePath = this.resolveSafePath(storageKey);
    return fsp.readFile(filePath);
  }

  async deleteObject(storageKey: string): Promise<void> {
    const filePath = this.resolveSafePath(storageKey);
    try {
      await fsp.unlink(filePath);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT') {
        throw err;
      }
    }
  }

  async exists(storageKey: string): Promise<boolean> {
    const filePath = this.resolveSafePath(storageKey);
    try {
      await fsp.access(filePath, fs.constants.F_OK);
      return true;
    } catch {
      return false;
    }
  }
}
