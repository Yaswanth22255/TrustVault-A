import path from 'node:path';
import { createApp } from './app.js';
import { config } from './config.js';
import { createPgDatabase } from './db/database.js';
import { runMigrations } from './db/migrate.js';
import { verifyRuntimeRoleLeastPrivilege } from './db/roleVerification.js';
import { seedBootstrapAdmin } from './db/seedAdmin.js';
import type { Database } from './db/types.js';
import { createStorageProvider } from './storage/createStorageProvider.js';
import { logger } from './utils/logger.js';

async function main(): Promise<void> {
  if (config.nodeEnv === 'production') {
    if (config.runMigrationsOnStart && !config.migrationDatabaseUrl) {
      throw new Error(
        'In production, startup migrations require MIGRATION_DATABASE_URL (or set RUN_MIGRATIONS_ON_START=false and run npm run migrate with MIGRATION_DATABASE_URL)',
      );
    }
    if (config.migrationDatabaseUrl && config.migrationDatabaseUrl === config.databaseUrl) {
      throw new Error(
        'In production, runtime DATABASE_URL must use the least-privilege trustvault_app role and must differ from MIGRATION_DATABASE_URL',
      );
    }
  }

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
    const { PgliteDatabase } = await import('./db/pgliteDatabase.js');
    db = new PgliteDatabase(pgliteDir);
  } else {
    throw new Error('DATABASE_URL is required in production');
  }

  if (config.nodeEnv !== 'production' && !config.migrationDatabaseUrl && config.runMigrationsOnStart) {
    const applied = await runMigrations(db);
    if (applied.length > 0) {
      logger.info('Applied database migrations on startup', { migrations: applied });
    }
  }

  if (config.nodeEnv === 'production') {
    const roleReport = await verifyRuntimeRoleLeastPrivilege(db);
    logger.info('Verified least-privilege runtime database role', {
      role: roleReport.currentUser,
      activeAuditTriggers: roleReport.activeAuditTriggers,
    });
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
