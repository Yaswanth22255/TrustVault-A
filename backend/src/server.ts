import path from 'node:path';
import { createApp } from './app.js';
import { config } from './config.js';
import { createPgDatabase } from './db/database.js';
import { runMigrations } from './db/migrate.js';
import { PgliteDatabase } from './db/pgliteDatabase.js';
import { seedBootstrapAdmin } from './db/seedAdmin.js';
import type { Database } from './db/types.js';
import { createStorageProvider } from './storage/createStorageProvider.js';
import { logger } from './utils/logger.js';

async function main(): Promise<void> {
  if (config.migrationDatabaseUrl && config.runMigrationsOnStart) {
    const migrationDb = createPgDatabase(config.migrationDatabaseUrl, config.databaseSsl);
    try {
      const applied = await runMigrations(migrationDb);
      if (applied.length > 0) {
        logger.info('Applied database migrations using MIGRATION_DATABASE_URL', {
          migrations: applied,
        });
      }
    } finally {
      await migrationDb.close();
    }
  }

  let db: Database;
  if (config.databaseUrl) {
    db = createPgDatabase(config.databaseUrl, config.databaseSsl);
  } else if (config.nodeEnv !== 'production') {
    const pgliteDir = path.resolve('./.pglite_data');
    logger.info('No DATABASE_URL set in development; using persistent local PGlite PostgreSQL', {
      dataDir: pgliteDir,
    });
    db = new PgliteDatabase(pgliteDir);
  } else {
    throw new Error('DATABASE_URL is required in production');
  }

  if (!config.migrationDatabaseUrl && config.runMigrationsOnStart) {
    const applied = await runMigrations(db);
    if (applied.length > 0) {
      logger.info('Applied database migrations on startup', { migrations: applied });
    }
  }

  const seeded = await seedBootstrapAdmin(db);
  if (seeded) {
    logger.info('Bootstrap administrator account seeded');
  }

  const storage = createStorageProvider(config);
  const app = createApp({ config, db, storage });

  const server = app.listen(config.port, () => {
    logger.info('TrustVault backend listening', {
      port: config.port,
      nodeEnv: config.nodeEnv,
      storageProvider: config.storageProvider,
    });
  });

  const shutdown = async () => {
    logger.info('Shutting down TrustVault server');
    server.close(async () => {
      await db.close();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  logger.error('Fatal startup error', {
    error: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});
