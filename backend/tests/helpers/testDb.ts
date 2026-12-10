import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../../src/app.js';
import { loadConfig, type AppConfig } from '../../src/config.js';
import { createPgDatabase } from '../../src/db/database.js';
import { runMigrations } from '../../src/db/migrate.js';
import { PgliteDatabase } from '../../src/db/pgliteDatabase.js';
import type { Database } from '../../src/db/types.js';
import { LocalPrivateStorage } from '../../src/storage/localPrivateStorage.js';
import type { Express } from 'express';

export { PgliteDatabase };

export interface TestHarness {
  app: Express;
  db: Database;
  storageDir: string;
  config: AppConfig;
  cleanup: () => Promise<void>;
}

export async function createTestHarness(configOverrides: Record<string, string> = {}): Promise<TestHarness> {
  process.env.NODE_ENV = 'test';
  process.env.DISABLE_RATE_LIMIT_FOR_TESTS = 'true';

  const storageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'trustvault-test-storage-'));
  const cfg = loadConfig({
    NODE_ENV: 'test',
    STORAGE_PROVIDER: 'local',
    STORAGE_LOCAL_DIR: storageDir,
    COOKIE_SECURE: 'false',
    SERVE_FRONTEND: 'false',
    ...configOverrides,
  });

  const testDbUrl = process.env.TEST_DATABASE_URL;
  const db: Database = testDbUrl ? createPgDatabase(testDbUrl, false) : new PgliteDatabase();

  await runMigrations(db);
  const storage = new LocalPrivateStorage(storageDir);
  const app = createApp({ config: cfg, db, storage });

  return {
    app,
    db,
    storageDir,
    config: cfg,
    cleanup: async () => {
      await db.close();
      await fs.rm(storageDir, { recursive: true, force: true });
    },
  };
}
