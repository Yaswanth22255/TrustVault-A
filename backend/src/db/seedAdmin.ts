import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import argon2 from 'argon2';
import { config } from '../config.js';
import { createPgDatabase } from './database.js';
import { runMigrations } from './migrate.js';
import type { Database } from './types.js';

export async function seedBootstrapAdmin(db: Database): Promise<boolean> {
  const email = config.bootstrapAdmin.email?.trim().toLowerCase();
  const password = config.bootstrapAdmin.password;
  if (!email || !password) {
    return false;
  }
  if (password.length < 12) {
    throw new Error('BOOTSTRAP_ADMIN_PASSWORD must be at least 12 characters');
  }

  const existing = await db.query<{ id: string }>(
    'SELECT id FROM users WHERE email = $1',
    [email],
  );
  if (existing.rowCount > 0) {
    return false;
  }

  const passwordHash = await argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });

  await db.query(
    `INSERT INTO users (id, email, display_name, password_hash, role)
     VALUES ($1, $2, $3, $4, 'ADMIN')`,
    [crypto.randomUUID(), email, config.bootstrapAdmin.name, passwordHash],
  );
  return true;
}

const __filename = fileURLToPath(import.meta.url);
const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isMain) {
  if (!config.databaseUrl) {
    console.error('ERROR: DATABASE_URL is required.');
    process.exit(1);
  }
  const db = createPgDatabase(config.databaseUrl, config.databaseSsl);
  try {
    await runMigrations(db);
    const created = await seedBootstrapAdmin(db);
    console.log(created ? 'Bootstrap admin created.' : 'Bootstrap admin skipped or already exists.');
  } finally {
    await db.close();
  }
}
