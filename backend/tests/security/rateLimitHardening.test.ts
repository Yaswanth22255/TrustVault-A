import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Request, Response } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { runMigrations } from '../../src/db/migrate.js';
import { createRateLimiter } from '../../src/middleware/rateLimitMiddleware.js';
import { LocalPrivateStorage } from '../../src/storage/localPrivateStorage.js';
import { PgliteDatabase } from '../helpers/testDb.js';

describe('F-02 — Rate-Limit Hardening, X-Forwarded-For Protection, Per-Account Throttle & Bounded Buckets', () => {
  it('ignores spoofed X-Forwarded-For headers when TRUST_PROXY is false (default)', async () => {
    process.env.NODE_ENV = 'test';
    delete process.env.DISABLE_RATE_LIMIT_FOR_TESTS;

    const storageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'trustvault-f02-xff-'));
    const cfg = loadConfig({
      NODE_ENV: 'test',
      STORAGE_PROVIDER: 'local',
      STORAGE_LOCAL_DIR: storageDir,
      COOKIE_SECURE: 'false',
      SERVE_FRONTEND: 'false',
    });
    expect(cfg.trustProxy).toBe(false);

    const db = new PgliteDatabase();
    await runMigrations(db);
    const app = createApp({ config: cfg, db, storage: new LocalPrivateStorage(storageDir) });

    try {
      let saw429At = -1;
      for (let i = 1; i <= 35; i++) {
        const res = await request(app)
          .post('/api/auth/register')
          .set('X-Forwarded-For', `198.51.100.${i}`)
          .send({
            email: `spoof-${i}@trustvault.test`,
            displayName: `Spoof User ${i}`,
            password: 'StrongPassword!2026',
          });
        if (res.status === 429) {
          saw429At = i;
          break;
        }
      }
      expect(saw429At).toBe(31);
    } finally {
      await db.close();
      await fs.rm(storageDir, { recursive: true, force: true });
    }
  }, 15000);

  it('enforces per-account login throttling even when X-Forwarded-For rotates behind a trusted proxy', async () => {
    process.env.NODE_ENV = 'test';
    delete process.env.DISABLE_RATE_LIMIT_FOR_TESTS;

    const storageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'trustvault-f02-acct-'));
    const cfg = loadConfig({
      NODE_ENV: 'test',
      TRUST_PROXY: '1',
      STORAGE_PROVIDER: 'local',
      STORAGE_LOCAL_DIR: storageDir,
      COOKIE_SECURE: 'false',
      SERVE_FRONTEND: 'false',
    });
    expect(cfg.trustProxy).toBe(1);

    const db = new PgliteDatabase();
    await runMigrations(db);
    const app = createApp({ config: cfg, db, storage: new LocalPrivateStorage(storageDir) });

    try {
      let victim429At = -1;
      for (let i = 1; i <= 15; i++) {
        const res = await request(app)
          .post('/api/auth/login')
          .set('X-Forwarded-For', `203.0.113.${i}`)
          .send({
            email: i % 2 === 0 ? 'Victim@TrustVault.Test' : 'victim@trustvault.test',
            password: 'WrongPassword123!',
          });
        if (res.status === 429) {
          victim429At = i;
          break;
        }
      }
      expect(victim429At).toBe(11);

      // Different account from another IP is unaffected by victim's per-account throttle
      const otherRes = await request(app)
        .post('/api/auth/login')
        .set('X-Forwarded-For', '203.0.113.99')
        .send({
          email: 'other@trustvault.test',
          password: 'WrongPassword123!',
        });
      expect(otherRes.status).toBe(401);
    } finally {
      await db.close();
      await fs.rm(storageDir, { recursive: true, force: true });
    }
  }, 15000);

  it('bounds in-memory rate-limit bucket growth under key churn and prunes expired buckets', async () => {
    process.env.NODE_ENV = 'test';
    delete process.env.DISABLE_RATE_LIMIT_FOR_TESTS;

    const limiter = createRateLimiter({
      windowMs: 50,
      maxRequests: 5,
      keyPrefix: 'bounded',
      maxBuckets: 5,
    });

    const mockRes = { setHeader: () => {} } as unknown as Response;

    for (let i = 0; i < 25; i++) {
      const mockReq = {
        ip: `10.0.0.${i}`,
        socket: { remoteAddress: `10.0.0.${i}` },
      } as unknown as Request;
      limiter(mockReq, mockRes, () => {});
      expect(limiter.getBucketCount()).toBeLessThanOrEqual(5);
    }

    await new Promise((r) => setTimeout(r, 70));

    // After window expiry, another batch sweeps expired entries cleanly
    const mockReq = {
      ip: '10.0.1.1',
      socket: { remoteAddress: '10.0.1.1' },
    } as unknown as Request;
    limiter(mockReq, mockRes, () => {});
    expect(limiter.getBucketCount()).toBeLessThanOrEqual(5);
  });
});
