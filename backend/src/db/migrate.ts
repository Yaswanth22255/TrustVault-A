import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Database } from './types.js';
import { createPgDatabase } from './database.js';
import { config } from '../config.js';
import { logger } from '../utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export async function runMigrations(db: Database): Promise<string[]> {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename VARCHAR(255) PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);

  const migrationsDir = path.join(__dirname, 'migrations');
  const files = (await fs.readdir(migrationsDir))
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const appliedResult = await db.query<{ filename: string }>(
    'SELECT filename FROM schema_migrations',
  );
  const applied = new Set(appliedResult.rows.map((r) => r.filename));

  const newlyApplied: string[] = [];
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = await fs.readFile(path.join(migrationsDir, file), 'utf8');
    await db.withTransaction(async (tx) => {
      await tx.exec(sql);
      await tx.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [file]);
    });
    newlyApplied.push(file);
  }

  return newlyApplied;
}

// CLI execution: `npm run migrate`
const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isMain) {
  let db: Database;
  const targetUrl = config.migrationDatabaseUrl ?? config.databaseUrl;
  if (targetUrl) {
    db = createPgDatabase(targetUrl, config.databaseSsl);
  } else if (config.nodeEnv !== 'production') {
    const { PgliteDatabase } = await import('./pgliteDatabase.js');
    db = new PgliteDatabase(path.resolve('./.pglite_data'));
  } else {
    console.error('ERROR: MIGRATION_DATABASE_URL or DATABASE_URL is required to run migrations in production.');
    process.exit(1);
  }
  try {
    const applied = await runMigrations(db);
    logger.info('Database migrations complete', { newlyApplied: applied });
    console.log(
      applied.length > 0
        ? `Applied migrations: ${applied.join(', ')}`
        : 'All migrations already applied.',
    );
  } finally {
    await db.close();
  }
}
