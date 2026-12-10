import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load .env from monorepo root first, then backend/ cwd if present
for (const candidate of [
  path.resolve(__dirname, '../../../.env'),
  path.resolve(__dirname, '../../.env'),
  path.resolve(process.cwd(), '.env'),
]) {
  if (fs.existsSync(candidate)) {
    dotenv.config({ path: candidate });
  }
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  APP_ORIGIN: z.string().default('http://localhost:5173'),
  SERVE_FRONTEND: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  TRUST_PROXY: z
    .string()
    .optional()
    .transform((v): boolean | number => {
      if (!v || v === 'false' || v === '0') return false;
      if (v === 'true') return true;
      if (/^\d+$/.test(v)) {
        const hops = Number.parseInt(v, 10);
        if (hops >= 1 && hops <= 10) return hops;
      }
      throw new Error('TRUST_PROXY must be "false", "true", or an integer hop count between 0 and 10');
    }),
  DATABASE_URL: z.string().optional(),
  MIGRATION_DATABASE_URL: z.string().optional(),
  RUN_MIGRATIONS_ON_START: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v !== 'false'),
  DATABASE_SSL: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  SESSION_TTL_HOURS: z.coerce.number().min(0.05).max(720).default(24),
  COOKIE_NAME: z.string().min(1).default('trustvault_session'),
  COOKIE_SECURE: z.enum(['true', 'false']).optional(),
  COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  CORS_ALLOWED_ORIGINS: z.string().default('http://localhost:5173'),
  STORAGE_PROVIDER: z.enum(['local', 's3']).default('local'),
  STORAGE_LOCAL_DIR: z.string().default('./.private_storage'),
  MAX_UPLOAD_BYTES: z.coerce.number().int().min(1024).max(104857600).default(26214400),
  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().default('auto'),
  S3_ENDPOINT: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_FORCE_PATH_STYLE: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  BOOTSTRAP_ADMIN_EMAIL: z.string().optional(),
  BOOTSTRAP_ADMIN_PASSWORD: z.string().optional(),
  BOOTSTRAP_ADMIN_NAME: z.string().default('TrustVault Security Admin'),
});

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  appOrigin: string;
  serveFrontend: boolean;
  trustProxy: boolean | number;
  databaseUrl: string | undefined;
  migrationDatabaseUrl: string | undefined;
  runMigrationsOnStart: boolean;
  databaseSsl: boolean;
  sessionTtlMs: number;
  cookieName: string;
  cookieSecure: boolean;
  cookieSameSite: 'lax' | 'strict' | 'none';
  corsAllowedOrigins: string[];
  storageProvider: 'local' | 's3';
  storageLocalDir: string;
  maxUploadBytes: number;
  s3: {
    bucket?: string;
    region: string;
    endpoint?: string;
    accessKeyId?: string;
    secretAccessKey?: string;
    forcePathStyle: boolean;
  };
  bootstrapAdmin: {
    email?: string;
    password?: string;
    name: string;
  };
}

export function loadConfig(overrides: Partial<Record<string, string | undefined>> = {}): AppConfig {
  const parsed = envSchema.parse({ ...process.env, ...overrides });

  const cookieSecure =
    parsed.COOKIE_SECURE !== undefined
      ? parsed.COOKIE_SECURE === 'true'
      : parsed.NODE_ENV === 'production';

  if (parsed.NODE_ENV === 'production' && !parsed.DATABASE_URL) {
    throw new Error('DATABASE_URL is required in production');
  }

  if (parsed.STORAGE_PROVIDER === 's3') {
    if (!parsed.S3_BUCKET || !parsed.S3_ACCESS_KEY_ID || !parsed.S3_SECRET_ACCESS_KEY) {
      throw new Error(
        'S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY are required when STORAGE_PROVIDER=s3',
      );
    }
  }

  const corsAllowedOrigins = parsed.CORS_ALLOWED_ORIGINS.split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    nodeEnv: parsed.NODE_ENV,
    port: parsed.PORT,
    appOrigin: parsed.APP_ORIGIN,
    serveFrontend: parsed.SERVE_FRONTEND ?? parsed.NODE_ENV === 'production',
    trustProxy: parsed.TRUST_PROXY,
    databaseUrl: parsed.DATABASE_URL,
    migrationDatabaseUrl: parsed.MIGRATION_DATABASE_URL || undefined,
    runMigrationsOnStart: parsed.RUN_MIGRATIONS_ON_START ?? true,
    databaseSsl: parsed.DATABASE_SSL ?? false,
    sessionTtlMs: Math.round(parsed.SESSION_TTL_HOURS * 60 * 60 * 1000),
    cookieName: parsed.COOKIE_NAME,
    cookieSecure,
    cookieSameSite: parsed.COOKIE_SAME_SITE,
    corsAllowedOrigins,
    storageProvider: parsed.STORAGE_PROVIDER,
    storageLocalDir: path.resolve(parsed.STORAGE_LOCAL_DIR),
    maxUploadBytes: parsed.MAX_UPLOAD_BYTES,
    s3: {
      bucket: parsed.S3_BUCKET,
      region: parsed.S3_REGION,
      endpoint: parsed.S3_ENDPOINT,
      accessKeyId: parsed.S3_ACCESS_KEY_ID,
      secretAccessKey: parsed.S3_SECRET_ACCESS_KEY,
      forcePathStyle: parsed.S3_FORCE_PATH_STYLE ?? false,
    },
    bootstrapAdmin: {
      email: parsed.BOOTSTRAP_ADMIN_EMAIL || undefined,
      password: parsed.BOOTSTRAP_ADMIN_PASSWORD || undefined,
      name: parsed.BOOTSTRAP_ADMIN_NAME,
    },
  };
}

export const config = loadConfig();
