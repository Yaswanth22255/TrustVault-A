import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import type { Server } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { runMigrations } from '../../src/db/migrate.js';
import { LocalPrivateStorage } from '../../src/storage/localPrivateStorage.js';
import { PgliteDatabase } from '../helpers/testDb.js';

/**
 * Portable HTTP Security & Functional Acceptance Suite.
 * Runs against a live HTTP server:
 * - Locally: boots a real HTTP server backed by PGlite + private storage
 * - Production/Staging: set TARGET_BASE_URL=https://your-deployed-app.example.com
 */
class HttpCookieClient {
  private cookieHeader = '';
  public csrfToken = '';

  constructor(private readonly baseUrl: string) {}

  async request(
    method: string,
    urlPath: string,
    options: {
      json?: unknown;
      formData?: FormData;
      omitCsrf?: boolean;
      extraHeaders?: Record<string, string>;
    } = {},
  ): Promise<{ status: number; headers: Headers; text: string; json: any }> {
    const headers: Record<string, string> = { ...(options.extraHeaders ?? {}) };
    if (this.cookieHeader) {
      headers.Cookie = this.cookieHeader;
    }
    if (
      !options.omitCsrf &&
      this.csrfToken &&
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method.toUpperCase())
    ) {
      headers['X-CSRF-Token'] = this.csrfToken;
    }

    let body: BodyInit | undefined;
    if (options.formData) {
      body = options.formData;
    } else if (options.json !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(options.json);
    }

    const res = await fetch(`${this.baseUrl}${urlPath}`, {
      method,
      headers,
      body,
    });

    const setCookie = res.headers.get('set-cookie');
    if (setCookie) {
      const firstPair = setCookie.split(';')[0];
      if (firstPair) {
        if (firstPair.endsWith('=')) {
          this.cookieHeader = '';
        } else {
          this.cookieHeader = firstPair;
        }
      }
    }

    const text = await res.text();
    let parsedJson: any = null;
    try {
      parsedJson = JSON.parse(text);
    } catch {
      parsedJson = null;
    }

    return {
      status: res.status,
      headers: res.headers,
      text,
      json: parsedJson,
    };
  }
}

describe('TrustVault End-to-End Security & Functional Acceptance Suite', () => {
  let baseUrl = process.env.TARGET_BASE_URL?.replace(/\/+$/, '') ?? '';
  let localServer: Server | null = null;
  let db: PgliteDatabase | null = null;
  let storageDir = '';

  const runSuffix = crypto.randomBytes(4).toString('hex');
  const ownerEmail = `owner-${runSuffix}@trustvault.test`;
  const recipientEmail = `recipient-${runSuffix}@trustvault.test`;
  const outsiderEmail = `outsider-${runSuffix}@trustvault.test`;
  const password = 'Acceptance!Password#2026';

  const ownerClient = new HttpCookieClient('');
  const recipientClient = new HttpCookieClient('');
  const outsiderClient = new HttpCookieClient('');

  let ownerId = '';
  let recipientId = '';
  let docId = '';

  beforeAll(async () => {
    if (!baseUrl) {
      process.env.NODE_ENV = 'test';
      process.env.DISABLE_RATE_LIMIT_FOR_TESTS = 'true';
      storageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'trustvault-accept-'));
      const cfg = loadConfig({
        NODE_ENV: 'test',
        STORAGE_PROVIDER: 'local',
        STORAGE_LOCAL_DIR: storageDir,
        COOKIE_SECURE: 'false',
        SERVE_FRONTEND: 'false',
      });
      db = new PgliteDatabase();
      await runMigrations(db);
      const storage = new LocalPrivateStorage(storageDir);
      const app = createApp({ config: cfg, db, storage });

      await new Promise<void>((resolve) => {
        localServer = app.listen(0, '127.0.0.1', () => {
          const addr = localServer!.address();
          if (addr && typeof addr === 'object') {
            baseUrl = `http://127.0.0.1:${addr.port}`;
          }
          resolve();
        });
      });
    }

    Object.assign(ownerClient, { baseUrl });
    Object.assign(recipientClient, { baseUrl });
    Object.assign(outsiderClient, { baseUrl });
  });

  afterAll(async () => {
    if (localServer) {
      await new Promise<void>((resolve) => localServer!.close(() => resolve()));
    }
    if (db) {
      await db.close();
    }
    if (storageDir) {
      await fs.rm(storageDir, { recursive: true, force: true });
    }
  });

  it('Workflow 1: Registration and authentication for separate accounts', async () => {
    const regA = await ownerClient.request('POST', '/api/auth/register', {
      json: { email: ownerEmail, displayName: 'Owner Account', password },
    });
    expect(regA.status).toBe(201);
    ownerId = regA.json.user.id;

    const regB = await recipientClient.request('POST', '/api/auth/register', {
      json: { email: recipientEmail, displayName: 'Recipient Account', password },
    });
    expect(regB.status).toBe(201);
    recipientId = regB.json.user.id;

    const regC = await outsiderClient.request('POST', '/api/auth/register', {
      json: { email: outsiderEmail, displayName: 'Outsider Account', password },
    });
    expect(regC.status).toBe(201);

    const loginA = await ownerClient.request('POST', '/api/auth/login', {
      json: { email: ownerEmail, password },
    });
    expect(loginA.status).toBe(200);
    ownerClient.csrfToken = loginA.json.csrfToken;

    const loginB = await recipientClient.request('POST', '/api/auth/login', {
      json: { email: recipientEmail, password },
    });
    expect(loginB.status).toBe(200);
    recipientClient.csrfToken = loginB.json.csrfToken;

    const loginC = await outsiderClient.request('POST', '/api/auth/login', {
      json: { email: outsiderEmail, password },
    });
    expect(loginC.status).toBe(200);
    outsiderClient.csrfToken = loginC.json.csrfToken;
  });

  it('Workflow 2 & G1: Private document upload and outsider denial', async () => {
    const fd = new FormData();
    fd.append(
      'file',
      new Blob(['TrustVault confidential acceptance payload v1'], { type: 'text/plain' }),
      'acceptance-secret.txt',
    );

    const up = await ownerClient.request('POST', '/api/documents', { formData: fd });
    expect(up.status).toBe(201);
    docId = up.json.document.id;
    expect(up.json.document.ownerId).toBe(ownerId);

    // Outsider cannot view, download, or inspect metadata
    const outMeta = await outsiderClient.request('GET', `/api/documents/${docId}`);
    const outView = await outsiderClient.request('GET', `/api/documents/${docId}/view`);
    const outDl = await outsiderClient.request('GET', `/api/documents/${docId}/download`);
    expect(outMeta.status).toBe(403);
    expect(outView.status).toBe(403);
    expect(outDl.status).toBe(403);
  });

  it('Workflow 3, 5, 6 & G3: Share with VIEW permission, allow view, block download', async () => {
    const share = await ownerClient.request('POST', `/api/documents/${docId}/permissions`, {
      json: { recipientId, permission: 'VIEW' },
    });
    expect(share.status).toBe(201);

    const recView = await recipientClient.request('GET', `/api/documents/${docId}/view`);
    expect(recView.status).toBe(200);
    expect(recView.text).toContain('TrustVault confidential acceptance payload v1');

    const recDl = await recipientClient.request('GET', `/api/documents/${docId}/download`);
    expect(recDl.status).toBe(403);
  });

  it('Workflow 4 & G3: Upgrade to DOWNLOAD permission and allow download', async () => {
    const share = await ownerClient.request('POST', `/api/documents/${docId}/permissions`, {
      json: { recipientId, permission: 'DOWNLOAD' },
    });
    expect(share.status).toBe(201);

    const recDl = await recipientClient.request('GET', `/api/documents/${docId}/download`);
    expect(recDl.status).toBe(200);
    expect(recDl.headers.get('content-disposition')).toMatch(/^attachment;/);
  });

  it('Workflow 7, 8 & G2: Immediate revocation and denial of previous URLs', async () => {
    const revoke = await ownerClient.request(
      'DELETE',
      `/api/documents/${docId}/permissions/${recipientId}`,
    );
    expect(revoke.status).toBe(200);

    const viewAfter = await recipientClient.request('GET', `/api/documents/${docId}/view`);
    const dlAfter = await recipientClient.request('GET', `/api/documents/${docId}/download`);
    const metaAfter = await recipientClient.request('GET', `/api/documents/${docId}`);
    expect(viewAfter.status).toBe(403);
    expect(dlAfter.status).toBe(403);
    expect(metaAfter.status).toBe(403);
  });

  it('Workflow 9 & G5: Audit history inspection and hash-chain verification', async () => {
    const audit = await ownerClient.request('GET', `/api/audit/events?documentId=${docId}`);
    expect(audit.status).toBe(200);
    const actions = audit.json.events.map((e: { action: string }) => e.action);
    expect(actions).toEqual(['REVOKE', 'DOWNLOAD', 'SHARE', 'VIEW', 'SHARE', 'UPLOAD']);

    const verify = await ownerClient.request('GET', '/api/audit/verify');
    expect(verify.status).toBe(200);
    expect(verify.json.verification.valid).toBe(true);
  });

  it('Workflow 10 & G4: Owner-only management and deletion', async () => {
    const outsiderDel = await outsiderClient.request('DELETE', `/api/documents/${docId}`);
    expect(outsiderDel.status).toBe(403);

    const ownerDel = await ownerClient.request('DELETE', `/api/documents/${docId}`);
    expect(ownerDel.status).toBe(200);

    const mine = await ownerClient.request('GET', '/api/documents/mine');
    expect(mine.status).toBe(200);
    expect(mine.json.documents.some((d: { id: string }) => d.id === docId)).toBe(false);
  });
});
