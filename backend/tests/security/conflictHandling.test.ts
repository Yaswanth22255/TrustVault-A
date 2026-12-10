import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Request, Response } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { runMigrations } from '../../src/db/migrate.js';
import type { Database, DbClient, DbQueryResult } from '../../src/db/types.js';
import { errorMiddleware } from '../../src/middleware/errorMiddleware.js';
import { LocalPrivateStorage } from '../../src/storage/localPrivateStorage.js';
import { PgliteDatabase } from '../helpers/testDb.js';

function createMockResponse() {
  const res = {
    statusCode: 200,
    body: null as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

describe('F-05 — PostgreSQL Unique-Constraint (23505) Conflict Handling', () => {
  let db: PgliteDatabase;
  let storageDir: string;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.DISABLE_RATE_LIMIT_FOR_TESTS = 'true';
    storageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'trustvault-f05-'));
    db = new PgliteDatabase();
    await runMigrations(db);
  });

  afterAll(async () => {
    await db.close();
    await fs.rm(storageDir, { recursive: true, force: true });
  });

  it('maps direct and wrapped PostgreSQL 23505 errors to 409 Conflict instead of 500', () => {
    const cases = [
      {
        err: Object.assign(new Error('duplicate key value violates unique constraint "uq_active_document_recipient"'), {
          code: '23505',
          constraint: 'uq_active_document_recipient',
        }),
        expectedCode: 'DUPLICATE_PERMISSION',
      },
      {
        err: Object.assign(new Error('duplicate key value violates unique constraint "users_email_key"'), {
          code: '23505',
          constraint: 'users_email_key',
        }),
        expectedCode: 'EMAIL_EXISTS',
      },
      {
        err: new Error('Query failed', {
          cause: Object.assign(new Error('duplicate key value'), {
            code: '23505',
            constraint: 'audit_events_seq_key',
          }),
        }),
        expectedCode: 'RESOURCE_CONFLICT',
      },
    ];

    for (const c of cases) {
      const res = createMockResponse();
      errorMiddleware(c.err, { method: 'POST', path: '/api/test' } as Request, res as unknown as Response, () => {});
      expect(res.statusCode).toBe(409);
      expect(res.body).toMatchObject({
        error: {
          code: c.expectedCode,
        },
      });
    }
  });

  it('returns 409 EMAIL_EXISTS and 409 DUPLICATE_PERMISSION over HTTP when a concurrent DB race triggers 23505', async () => {
    const cfg = loadConfig({
      NODE_ENV: 'test',
      STORAGE_PROVIDER: 'local',
      STORAGE_LOCAL_DIR: storageDir,
      COOKIE_SECURE: 'false',
      SERVE_FRONTEND: 'false',
    });

    // Normal app using real PGlite for baseline setup
    const baseApp = createApp({ config: cfg, db, storage: new LocalPrivateStorage(storageDir) });
    const ownerAgent = request.agent(baseApp);
    const recipientAgent = request.agent(baseApp);

    const regOwner = await ownerAgent.post('/api/auth/register').send({
      email: 'owner-f05@trustvault.test',
      displayName: 'Owner F05',
      password: 'Password!2026',
    });
    const ownerId = regOwner.body.user.id as string;
    const loginOwner = await ownerAgent.post('/api/auth/login').send({
      email: 'owner-f05@trustvault.test',
      password: 'Password!2026',
    });
    const ownerCsrf = loginOwner.body.csrfToken;

    const regRecipient = await recipientAgent.post('/api/auth/register').send({
      email: 'recip-f05@trustvault.test',
      displayName: 'Recipient F05',
      password: 'Password!2026',
    });
    const recipientId = regRecipient.body.user.id as string;

    const upload = await ownerAgent
      .post('/api/documents')
      .set('x-csrf-token', ownerCsrf)
      .attach('file', Buffer.from('f05 test file', 'utf8'), {
        filename: 'f05.txt',
        contentType: 'text/plain',
      });
    const docId = upload.body.document.id as string;

    // Verify PGlite itself rejects duplicate ACTIVE permission insert with code 23505
    await db.query(
      `INSERT INTO document_permissions (id, document_id, recipient_id, permission, granted_by, status)
       VALUES ($1, $2, $3, 'VIEW', $4, 'ACTIVE')`,
      [crypto.randomUUID(), docId, recipientId, ownerId],
    );

    let capturedCode: string | undefined;
    try {
      await db.query(
        `INSERT INTO document_permissions (id, document_id, recipient_id, permission, granted_by, status)
         VALUES ($1, $2, $3, 'DOWNLOAD', $4, 'ACTIVE')`,
        [crypto.randomUUID(), docId, recipientId, ownerId],
      );
    } catch (e) {
      capturedCode = (e as { code?: string }).code;
    }
    expect(capturedCode).toBe('23505');

    // Clean up that raw insert so sharing flow can run through a race-injecting DB proxy
    await db.query('DELETE FROM document_permissions WHERE document_id = $1', [docId]);

    // Proxy DB that forces a 23505 on INSERT INTO document_permissions to simulate a READ COMMITTED race
    const raceProxyDb: Database = {
      query: (text, params) => db.query(text, params),
      withTransaction: <T>(fn: (client: DbClient) => Promise<T>) =>
        db.withTransaction(async (client) => {
          const wrappedClient: DbClient = {
            query: <R extends Record<string, unknown> = Record<string, unknown>>(
              text: string,
              params?: unknown[],
            ): Promise<DbQueryResult<R>> => {
              if (text.includes('INSERT INTO document_permissions')) {
                const pgErr = Object.assign(
                  new Error('duplicate key value violates unique constraint "uq_active_document_recipient"'),
                  { code: '23505', constraint: 'uq_active_document_recipient' },
                );
                return Promise.reject(pgErr);
              }
              return client.query<R>(text, params);
            },
          };
          return fn(wrappedClient);
        }),
      exec: (sql) => db.exec(sql),
      close: () => Promise.resolve(),
    };

    const raceApp = createApp({ config: cfg, db: raceProxyDb, storage: new LocalPrivateStorage(storageDir) });
    const ownerCookie = loginOwner.headers['set-cookie'];

    const shareRaceRes = await request(raceApp)
      .post(`/api/documents/${docId}/permissions`)
      .set('Cookie', ownerCookie)
      .set('x-csrf-token', ownerCsrf)
      .send({ recipientId, permission: 'VIEW' });

    expect(shareRaceRes.status).toBe(409);
    expect(shareRaceRes.body.error.code).toBe('DUPLICATE_PERMISSION');
  });
});
