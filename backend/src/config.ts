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
    .preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : typeof v === 'string' ? v.trim().toLowerCase() : v),
      z.enum(['true', 'false']).optional(),
    )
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

function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]' || host === '0.0.0.0';
}

function parseStrictOrigin(rawOrigin: string, label: string, requireHttpsNonLocal: boolean): string {
  const trimmed = rawOrigin.trim();
  if (!trimmed || trimmed.includes('*')) {
    throw new Error(`${label} must be an explicit origin without wildcards`);
  }
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error(`${label} contains an invalid URL: ${trimmed}`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`${label} must use http or https scheme`);
  }
  if (url.origin !== trimmed) {
    throw new Error(`${label} must be a clean origin without path, query, hash, or trailing slash: ${trimmed}`);
  }
  if (requireHttpsNonLocal) {
    if (url.protocol !== 'https:') {
      throw new Error(`${label} must use https:// in production: ${trimmed}`);
    }
    if (isLoopbackHost(url.hostname)) {
      throw new Error(`${label} cannot point to localhost or loopback addresses in production: ${trimmed}`);
    }
  }
  return url.origin;
}

export function parseS3Endpoint(rawEndpoint: string | undefined, isProd: boolean): string {
  const trimmed = rawEndpoint?.trim() ?? '';
  if (!trimmed) {
    throw new Error(
      'S3_ENDPOINT is required when STORAGE_PROVIDER=s3 (e.g. https://s3.eu-central-003.backblazeb2.com)',
    );
  }
  if (trimmed.includes('*') || /\s/.test(trimmed)) {
    throw new Error('S3_ENDPOINT contains invalid characters or whitespace');
  }
  const normalized = trimmed.replace(/\/+$/, '');
  let url: URL;
  try {
    url = new URL(normalized);
  } catch {
    throw new Error(`S3_ENDPOINT is not a valid URL (must include https:// scheme): ${trimmed}`);
  }
  if (url.username || url.password) {
    throw new Error('S3_ENDPOINT must not contain embedded credentials');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(`S3_ENDPOINT must use https:// scheme: ${trimmed}`);
  }
  if (url.origin !== normalized) {
    throw new Error(
      `S3_ENDPOINT must be a clean base endpoint origin without path, query, or fragment: ${trimmed}`,
    );
  }
  if (url.protocol !== 'https:') {
    if (isProd || !isLoopbackHost(url.hostname)) {
      throw new Error(`S3_ENDPOINT must use https:// scheme: ${trimmed}`);
    }
  }
  if (isProd && isLoopbackHost(url.hostname)) {
    throw new Error(`S3_ENDPOINT cannot point to localhost or loopback addresses in production: ${trimmed}`);
  }
  return url.origin;
}

export function loadConfig(overrides: Partial<Record<string, string | undefined>> = {}): AppConfig {
  const rawEnv = { ...process.env, ...overrides };
  const parsed = envSchema.parse(rawEnv);
  const isProd = parsed.NODE_ENV === 'production';

  const cookieSecure =
    parsed.COOKIE_SECURE !== undefined
      ? parsed.COOKIE_SECURE === 'true'
      : isProd;

  if (parsed.COOKIE_SAME_SITE === 'none' && !cookieSecure) {
    throw new Error('COOKIE_SAME_SITE=none requires COOKIE_SECURE=true');
  }

  if (isProd && !cookieSecure) {
    throw new Error('COOKIE_SECURE=false is not permitted in production');
  }

  if (isProd && !parsed.DATABASE_URL) {
    throw new Error('DATABASE_URL is required in production');
  }

  if (isProd && !rawEnv.APP_ORIGIN?.trim()) {
    throw new Error('APP_ORIGIN must be explicitly configured in production');
  }
  if (isProd && !rawEnv.CORS_ALLOWED_ORIGINS?.trim()) {
    throw new Error('CORS_ALLOWED_ORIGINS must be explicitly configured in production');
  }

  const appOrigin = parseStrictOrigin(parsed.APP_ORIGIN, 'APP_ORIGIN', isProd);

  let s3Bucket = parsed.S3_BUCKET?.trim() || undefined;
  let s3Region = parsed.S3_REGION.trim();
  let s3Endpoint = parsed.S3_ENDPOINT?.trim() || undefined;
  let s3AccessKeyId = parsed.S3_ACCESS_KEY_ID?.trim() || undefined;
  let s3SecretAccessKey = parsed.S3_SECRET_ACCESS_KEY?.trim() || undefined;

  if (parsed.STORAGE_PROVIDER === 's3') {
    if (!s3Bucket || !s3AccessKeyId || !s3SecretAccessKey) {
      throw new Error(
        'S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY are required when STORAGE_PROVIDER=s3',
      );
    }
    if (!s3Region) {
      throw new Error('S3_REGION is required when STORAGE_PROVIDER=s3');
    }
    s3Endpoint = parseS3Endpoint(s3Endpoint, isProd);
    const b2Match = /^s3\.([a-z0-9-]+)\.backblazeb2\.com$/i.exec(new URL(s3Endpoint).hostname);
    if (b2Match && s3Region.toLowerCase() !== b2Match[1].toLowerCase()) {
      throw new Error(
        `S3_REGION (${s3Region}) must match Backblaze B2 endpoint region (${b2Match[1]})`,
      );
    }
  }

  const rawCorsEntries = parsed.CORS_ALLOWED_ORIGINS.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (rawCorsEntries.length === 0) {
    throw new Error('CORS_ALLOWED_ORIGINS must include at least one allowed origin');
  }
  const corsAllowedOrigins = rawCorsEntries.map((origin) =>
    parseStrictOrigin(origin, 'CORS_ALLOWED_ORIGINS', isProd),
  );

  return {
    nodeEnv: parsed.NODE_ENV,
    port: parsed.PORT,
    appOrigin,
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
      bucket: s3Bucket,
      region: s3Region,
      endpoint: s3Endpoint,
      accessKeyId: s3AccessKeyId,
      secretAccessKey: s3SecretAccessKey,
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
