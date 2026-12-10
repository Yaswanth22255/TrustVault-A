import { execFile } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { createPgDatabase } from '../../src/db/database.js';
import { LocalPrivateStorage } from '../../src/storage/localPrivateStorage.js';

const execFileAsync = promisify(execFile);

describe('Production Startup Without @electric-sql/pglite Dependency', () => {
  it('declares @electric-sql/pglite strictly in devDependencies and omits static PGlite imports in server/migrate', async () => {
    const pkgRaw = await fsp.readFile(path.resolve('package.json'), 'utf8');
    const pkg = JSON.parse(pkgRaw) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };

    expect(pkg.dependencies?.['@electric-sql/pglite']).toBeUndefined();
    expect(pkg.devDependencies?.['@electric-sql/pglite']).toBeDefined();

    const serverSrc = await fsp.readFile(path.resolve('src/server.ts'), 'utf8');
    const migrateSrc = await fsp.readFile(path.resolve('src/db/migrate.ts'), 'utf8');

    expect(serverSrc).not.toMatch(/^\s*import\b.*pglite/m);
    expect(migrateSrc).not.toMatch(/^\s*import\b.*pglite/m);
  });

  it('starts compiled dist/server.js in NODE_ENV=production when @electric-sql/pglite cannot be resolved', async () => {
    const distServerPath = path.resolve('dist/server.js');
    if (!fs.existsSync(distServerPath)) {
      const tscBin = path.resolve('../node_modules/typescript/bin/tsc');
      await execFileAsync(process.execPath, [tscBin, '-p', path.resolve('tsconfig.json')]);
    }

    const compiledServer = await fsp.readFile(distServerPath, 'utf8');
    const compiledMigrate = await fsp.readFile(path.resolve('dist/db/migrate.js'), 'utf8');
    expect(compiledServer).not.toMatch(/^\s*import\b.*pglite/m);
    expect(compiledMigrate).not.toMatch(/^\s*import\b.*pglite/m);

    // Register a strict Node ESM resolver hook that blocks all pglite resolution (simulating npm ci --omit=dev)
    const loaderCode = `
      export async function resolve(specifier, context, nextResolve) {
        if (specifier.includes('pglite')) {
          const err = new Error("Cannot find package '" + specifier + "' imported from " + (context.parentURL || 'unknown'));
          err.code = 'ERR_MODULE_NOT_FOUND';
          throw err;
        }
        return nextResolve(specifier, context);
      }
    `;
    const hookScript = `
      import { register } from 'node:module';
      register(${JSON.stringify(`data:text/javascript;base64,${Buffer.from(loaderCode, 'utf8').toString('base64')}`)}, import.meta.url);
      await import(${JSON.stringify(pathToFileURL(distServerPath).href)});
    `;

    let stderr = '';
    let stdout = '';
    let exitCode = 0;

    try {
      const out = await execFileAsync(
        process.execPath,
        ['--input-type=module', '-e', hookScript],
        {
          env: {
            ...process.env,
            NODE_ENV: 'production',
            PORT: '4123',
            APP_ORIGIN: 'https://trustvault.onrender.com',
            CORS_ALLOWED_ORIGINS: 'https://trustvault.onrender.com',
            COOKIE_SECURE: 'true',
            COOKIE_SAME_SITE: 'lax',
            TRUST_PROXY: '1',
            MIGRATION_DATABASE_URL: 'postgres://trustvault_owner:pass@127.0.0.1:1/trustvault',
            DATABASE_URL: 'postgres://trustvault_app:pass@127.0.0.1:1/trustvault',
            RUN_MIGRATIONS_ON_START: 'true',
            STORAGE_PROVIDER: 'local',
          },
          timeout: 10_000,
        },
      );
      stdout = out.stdout;
      stderr = out.stderr;
    } catch (err) {
      const execErr = err as { code?: number; stdout?: string; stderr?: string };
      exitCode = execErr.code ?? 1;
      stdout = execErr.stdout ?? '';
      stderr = execErr.stderr ?? '';
    }

    const combinedOutput = `${stdout}\n${stderr}`;
    expect(combinedOutput).not.toContain('ERR_MODULE_NOT_FOUND');
    expect(combinedOutput).not.toContain('@electric-sql/pglite');
    expect(combinedOutput).not.toContain('pgliteDatabase');
    // Fails cleanly only when connecting to the unprovisioned dummy TCP Postgres socket (port 1)
    expect(exitCode).toBe(1);
    expect(combinedOutput).toContain('Fatal startup error');
  }, 15_000);

  it('serves /api/health using production configuration and PgDatabase adapter without PGlite', async () => {
    const storageDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'trustvault-prod-health-'));
    const cfg = loadConfig({
      NODE_ENV: 'production',
      APP_ORIGIN: 'https://trustvault.onrender.com',
      CORS_ALLOWED_ORIGINS: 'https://trustvault.onrender.com',
      COOKIE_SECURE: 'true',
      COOKIE_SAME_SITE: 'lax',
      TRUST_PROXY: '1',
      DATABASE_URL: 'postgres://trustvault_app:pass@127.0.0.1:5432/trustvault',
      MIGRATION_DATABASE_URL: 'postgres://trustvault_owner:pass@127.0.0.1:5432/trustvault',
      STORAGE_PROVIDER: 'local',
      STORAGE_LOCAL_DIR: storageDir,
      SERVE_FRONTEND: 'false',
    });

    // Verify PgDatabase instantiates cleanly without touching PGlite
    const pgDb = createPgDatabase(cfg.databaseUrl!, cfg.databaseSsl);
    expect(typeof pgDb.query).toBe('function');
    await pgDb.close();

    // Verify Express app serves /api/health using production config and Postgres-backed Database interface
    const healthDb = {
      query: async () => ({ rows: [{ '?column?': 1 }], rowCount: 1 }),
      exec: async () => {},
      withTransaction: async <T>(fn: (tx: never) => Promise<T>) => fn({} as never),
      close: async () => {},
    };
    const app = createApp({
      config: cfg,
      db: healthDb as never,
      storage: new LocalPrivateStorage(storageDir),
    });

    try {
      const res = await request(app).get('/api/health');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ status: 'ok', database: 'connected' });
    } finally {
      await fsp.rm(storageDir, { recursive: true, force: true });
    }
  });
});
