import { createApp } from './app.js';
import { config } from './config.js';
import { createPgDatabase } from './db/database.js';
import { runMigrations } from './db/migrate.js';
import { seedBootstrapAdmin } from './db/seedAdmin.js';
import { createStorageProvider } from './storage/createStorageProvider.js';
import { logger } from './utils/logger.js';

async function main(): Promise<void> {
  if (!config.databaseUrl) {
    throw new Error('DATABASE_URL is required to start the TrustVault server');
  }

  const db = createPgDatabase(config.databaseUrl, config.databaseSsl);
  const applied = await runMigrations(db);
  if (applied.length > 0) {
    logger.info('Applied database migrations on startup', { migrations: applied });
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
