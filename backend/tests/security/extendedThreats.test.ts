import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import argon2 from 'argon2';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { runMigrations } from '../../src/db/migrate.js';
import { LocalPrivateStorage } from '../../src/storage/localPrivateStorage.js';
import { PgliteDatabase } from '../helpers/testDb.js';

describe('Extended Threat Mitigations (Brute-Force, SQLi, CORS, Admin Isolation, Restart Persistence)', () => {
  it('enforces rate limiting on brute-force login attempts (429)', async () => {
    process.env.NODE_ENV = 'test';
    delete process.env.DISABLE_RATE_LIMIT_FOR_TESTS;

    const storageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'trustvault-rl-'));
    const cfg = loadConfig({
      NODE_ENV: 'test',
      STORAGE_PROVIDER: 'local',
      STORAGE_LOCAL_DIR: storageDir,
      COOKIE_SECURE: 'false',
      SERVE_FRONTEND: 'false',
    });
    const db = new PgliteDatabase();
    await runMigrations(db);
    const app = createApp({ config: cfg, db, storage: new LocalPrivateStorage(storageDir) });

    try {
      let saw429 = false;
      for (let i = 0; i < 35; i++) {
        const res = await request(app).post('/api/auth/login').send({
          email: 'brute@trustvault.test',
          password: 'WrongPassword123!',
        });
        if (res.status === 429) {
          saw429 = true;
          break;
        }
      }
      expect(saw429).toBe(true);
    } finally {
      await db.close();
      await fs.rm(storageDir, { recursive: true, force: true });
    }
  }, 15000);

  it('blocks disallowed cross-origin mutations, prevents SQLi, and enforces ADMIN document isolation', async () => {
    process.env.NODE_ENV = 'test';
    process.env.DISABLE_RATE_LIMIT_FOR_TESTS = 'true';

    const storageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'trustvault-threat-'));
    const cfg = loadConfig({
      NODE_ENV: 'test',
      STORAGE_PROVIDER: 'local',
      STORAGE_LOCAL_DIR: storageDir,
      COOKIE_SECURE: 'false',
      SERVE_FRONTEND: 'false',
      APP_ORIGIN: 'https://trustvault.example.com',
      CORS_ALLOWED_ORIGINS: 'https://trustvault.example.com',
    });
    const db = new PgliteDatabase();
    await runMigrations(db);
    const app = createApp({ config: cfg, db, storage: new LocalPrivateStorage(storageDir) });

    try {
      // Seed an ADMIN account directly in DB (never via public signup)
      const adminHash = await argon2.hash('AdminSecretPass!2026', { type: argon2.argon2id });
      await db.query(
        `INSERT INTO users (id, email, display_name, password_hash, role)
         VALUES ($1, 'secadmin@trustvault.test', 'Sec Admin', $2, 'ADMIN')`,
        [crypto.randomUUID(), adminHash],
      );

      // Register normal user
      const userAgent = request.agent(app);
      await userAgent.post('/api/auth/register').send({
        email: 'user1@trustvault.test',
        displayName: 'User One',
        password: 'UserSecretPass!2026',
      });
      const loginUser = await userAgent.post('/api/auth/login').send({
        email: 'user1@trustvault.test',
        password: 'UserSecretPass!2026',
      });
      const userCsrf = loginUser.body.csrfToken;

      // Upload private doc
      const up = await userAgent
        .post('/api/documents')
        .set('X-CSRF-Token', userCsrf)
        .attach('file', Buffer.from('Top secret user content'), 'private.txt');
      expect(up.status).toBe(201);
      const docId = up.body.document.id;

      // Cross-origin POST blocked
      const evilOrigin = await userAgent
        .post('/api/documents')
        .set('Origin', 'https://evil-attacker.test')
        .set('X-CSRF-Token', userCsrf)
        .attach('file', Buffer.from('Evil'), 'evil.txt');
      expect(evilOrigin.status).toBe(403);

      // SQL injection payloads in search & login do not leak data or error
      const sqliLogin = await request(app).post('/api/auth/login').send({
        email: "' OR '1'='1",
        password: "' OR '1'='1",
      });
      expect(sqliLogin.status).toBe(400); // Zod email validation rejects

      const sqliSearch = await userAgent.get("/api/documents/mine?q=' OR 1=1 --");
      expect(sqliSearch.status).toBe(200);
      expect(sqliSearch.body.documents).toHaveLength(0);

      // Normal user blocked from /api/admin/overview
      const nonAdminOverview = await userAgent.get('/api/admin/overview');
      expect(nonAdminOverview.status).toBe(403);

      // Admin can inspect /api/admin/overview but CANNOT silently read User1's private document
      const adminAgent = request.agent(app);
      await adminAgent.post('/api/auth/login').send({
        email: 'secadmin@trustvault.test',
        password: 'AdminSecretPass!2026',
      });
      const adminOverview = await adminAgent.get('/api/admin/overview');
      expect(adminOverview.status).toBe(200);

      const adminSilentRead = await adminAgent.get(`/api/documents/${docId}/view`);
      expect(adminSilentRead.status).toBe(403);
    } finally {
      await db.close();
      await fs.rm(storageDir, { recursive: true, force: true });
    }
  }, 15000);

  it('persists documents, permissions, sessions, and audit chain across server restart', async () => {
    process.env.NODE_ENV = 'test';
    process.env.DISABLE_RATE_LIMIT_FOR_TESTS = 'true';

    const storageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'trustvault-persist-'));
    const cfg = loadConfig({
      NODE_ENV: 'test',
      STORAGE_PROVIDER: 'local',
      STORAGE_LOCAL_DIR: storageDir,
      COOKIE_SECURE: 'false',
      SERVE_FRONTEND: 'false',
    });

    // Simulate persistent database across app restart
    const sharedDb = new PgliteDatabase();
    await runMigrations(sharedDb);

    try {
      const app1 = createApp({
        config: cfg,
        db: sharedDb,
        storage: new LocalPrivateStorage(storageDir),
      });

      const agent1 = request.agent(app1);
      await agent1.post('/api/auth/register').send({
        email: 'persist@trustvault.test',
        displayName: 'Persist User',
        password: 'PersistPassword!2026',
      });
      const login1 = await agent1.post('/api/auth/login').send({
        email: 'persist@trustvault.test',
        password: 'PersistPassword!2026',
      });
      const csrf1 = login1.body.csrfToken;
      const cookieHeader = login1.headers['set-cookie']?.[0]?.split(';')[0] ?? '';
      expect(cookieHeader).toBeTruthy();

      const up = await agent1
        .post('/api/documents')
        .set('X-CSRF-Token', csrf1)
        .attach('file', Buffer.from('Persisted across restart'), 'persisted.txt');
      expect(up.status).toBe(201);
      const docId = up.body.document.id;

      // Create brand new Express app & StorageProvider instance (simulating server restart)
      const app2 = createApp({
        config: cfg,
        db: sharedDb,
        storage: new LocalPrivateStorage(storageDir),
      });

      const viewAfterRestart = await request(app2)
        .get(`/api/documents/${docId}/view`)
        .set('Cookie', cookieHeader);
      expect(viewAfterRestart.status).toBe(200);
      expect(viewAfterRestart.text).toBe('Persisted across restart');

      const verifyAfterRestart = await request(app2)
        .get('/api/audit/verify')
        .set('Cookie', cookieHeader);
      expect(verifyAfterRestart.status).toBe(200);
      expect(verifyAfterRestart.body.verification.valid).toBe(true);
    } finally {
      await sharedDb.close();
      await fs.rm(storageDir, { recursive: true, force: true });
    }
  });
});
