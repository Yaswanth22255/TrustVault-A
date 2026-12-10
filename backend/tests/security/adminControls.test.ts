import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import argon2 from 'argon2';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { runMigrations } from '../../src/db/migrate.js';
import { LocalPrivateStorage } from '../../src/storage/localPrivateStorage.js';
import { PgliteDatabase } from '../helpers/testDb.js';

describe('F-04 & G4 — Administrator Document Governance and Audit Trail', () => {
  let db: PgliteDatabase;
  let storageDir: string;
  let app: ReturnType<typeof createApp>;

  let adminId: string;
  let ownerId: string;
  let recipientId: string;
  let outsiderId: string;

  let adminAgent: ReturnType<typeof request.agent>;
  let ownerAgent: ReturnType<typeof request.agent>;
  let recipientAgent: ReturnType<typeof request.agent>;
  let outsiderAgent: ReturnType<typeof request.agent>;

  let adminCsrf = '';
  let ownerCsrf = '';
  let outsiderCsrf = '';

  let ownerDocId = '';

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.DISABLE_RATE_LIMIT_FOR_TESTS = 'true';

    storageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'trustvault-admin-f04-'));
    const cfg = loadConfig({
      NODE_ENV: 'test',
      STORAGE_PROVIDER: 'local',
      STORAGE_LOCAL_DIR: storageDir,
      COOKIE_SECURE: 'false',
      SERVE_FRONTEND: 'false',
    });

    db = new PgliteDatabase();
    await runMigrations(db);
    app = createApp({ config: cfg, db, storage: new LocalPrivateStorage(storageDir) });

    adminId = crypto.randomUUID();
    const adminHash = await argon2.hash('AdminPass!2026', { type: argon2.argon2id });
    await db.query(
      `INSERT INTO users (id, email, display_name, password_hash, role)
       VALUES ($1, 'gov-admin@trustvault.test', 'Gov Admin', $2, 'ADMIN')`,
      [adminId, adminHash],
    );

    ownerAgent = request.agent(app);
    recipientAgent = request.agent(app);
    outsiderAgent = request.agent(app);
    adminAgent = request.agent(app);

    const regOwner = await ownerAgent.post('/api/auth/register').send({
      email: 'owner-f04@trustvault.test',
      displayName: 'Doc Owner',
      password: 'OwnerPass!2026',
    });
    ownerId = regOwner.body.user.id;

    const regRecipient = await recipientAgent.post('/api/auth/register').send({
      email: 'recipient-f04@trustvault.test',
      displayName: 'Doc Recipient',
      password: 'RecipientPass!2026',
    });
    recipientId = regRecipient.body.user.id;

    const regOutsider = await outsiderAgent.post('/api/auth/register').send({
      email: 'outsider-f04@trustvault.test',
      displayName: 'Outsider User',
      password: 'OutsiderPass!2026',
      role: 'ADMIN',
    });
    expect(regOutsider.body.user.role).toBe('USER');
    outsiderId = regOutsider.body.user.id;

    const loginAdmin = await adminAgent.post('/api/auth/login').send({
      email: 'gov-admin@trustvault.test',
      password: 'AdminPass!2026',
    });
    adminCsrf = loginAdmin.body.csrfToken;

    const loginOwner = await ownerAgent.post('/api/auth/login').send({
      email: 'owner-f04@trustvault.test',
      password: 'OwnerPass!2026',
    });
    ownerCsrf = loginOwner.body.csrfToken;

    await recipientAgent.post('/api/auth/login').send({
      email: 'recipient-f04@trustvault.test',
      password: 'RecipientPass!2026',
    });

    const loginOutsider = await outsiderAgent.post('/api/auth/login').send({
      email: 'outsider-f04@trustvault.test',
      password: 'OutsiderPass!2026',
    });
    outsiderCsrf = loginOutsider.body.csrfToken;

    const uploadRes = await ownerAgent
      .post('/api/documents')
      .set('x-csrf-token', ownerCsrf)
      .attach('file', Buffer.from('Confidential board resolution for F-04 admin test.', 'utf8'), {
        filename: 'board-resolution.txt',
        contentType: 'text/plain',
      });
    expect(uploadRes.status).toBe(201);
    ownerDocId = uploadRes.body.document.id;
  });

  afterAll(async () => {
    await db.close();
    await fs.rm(storageDir, { recursive: true, force: true });
  });

  it('denies ADMIN automatic content view/download and self-grant, while allowing audited metadata & overview inspection', async () => {
    const overviewRes = await adminAgent.get('/api/admin/overview');
    expect(overviewRes.status).toBe(200);
    expect(overviewRes.body.overview.documents.some((d: { id: string }) => d.id === ownerDocId)).toBe(true);

    const metaRes = await adminAgent.get(`/api/documents/${ownerDocId}`);
    expect(metaRes.status).toBe(200);
    expect(metaRes.body.document.effectiveRole).toBe('ADMIN');
    expect(metaRes.body.document.canManage).toBe(true);
    expect(metaRes.body.document.canView).toBe(false);
    expect(metaRes.body.document.canDownload).toBe(false);

    const viewRes = await adminAgent.get(`/api/documents/${ownerDocId}/view`);
    expect(viewRes.status).toBe(403);

    const downloadRes = await adminAgent.get(`/api/documents/${ownerDocId}/download`);
    expect(downloadRes.status).toBe(403);

    const selfGrantRes = await adminAgent
      .post(`/api/documents/${ownerDocId}/permissions`)
      .set('x-csrf-token', adminCsrf)
      .send({ recipientId: adminId, permission: 'VIEW' });
    expect(selfGrantRes.status).toBe(400);

    // Non-admin outsider cannot inspect admin overview or manage owner's doc
    const userOverview = await outsiderAgent.get('/api/admin/overview');
    expect(userOverview.status).toBe(403);

    const outsiderShare = await outsiderAgent
      .post(`/api/documents/${ownerDocId}/permissions`)
      .set('x-csrf-token', outsiderCsrf)
      .send({ recipientId: outsiderId, permission: 'VIEW', ownerId: outsiderId });
    expect(outsiderShare.status).toBe(403);
  });

  it('authorises ADMIN to share, update permissions, revoke, and delete documents with complete before/after audit records', async () => {
    // 1. ADMIN shares document with recipient (VIEW)
    const grantRes = await adminAgent
      .post(`/api/documents/${ownerDocId}/permissions`)
      .set('x-csrf-token', adminCsrf)
      .send({ recipientId, permission: 'VIEW' });
    expect(grantRes.status).toBe(201);
    expect(grantRes.body.permission.permission).toBe('VIEW');

    // Recipient can view, cannot download
    expect((await recipientAgent.get(`/api/documents/${ownerDocId}/view`)).status).toBe(200);
    expect((await recipientAgent.get(`/api/documents/${ownerDocId}/download`)).status).toBe(403);

    // 2. ADMIN upgrades permission to DOWNLOAD
    const updateRes = await adminAgent
      .post(`/api/documents/${ownerDocId}/permissions`)
      .set('x-csrf-token', adminCsrf)
      .send({ recipientId, permission: 'DOWNLOAD' });
    expect(updateRes.status).toBe(201);
    expect(updateRes.body.permission.permission).toBe('DOWNLOAD');

    // Recipient can now download
    expect((await recipientAgent.get(`/api/documents/${ownerDocId}/download`)).status).toBe(200);

    // 3. ADMIN revokes recipient's permission
    const revokeRes = await adminAgent
      .delete(`/api/documents/${ownerDocId}/permissions/${recipientId}`)
      .set('x-csrf-token', adminCsrf);
    expect(revokeRes.status).toBe(200);

    // Immediate revocation applies to recipient
    expect((await recipientAgent.get(`/api/documents/${ownerDocId}/view`)).status).toBe(403);
    expect((await recipientAgent.get(`/api/documents/${ownerDocId}/download`)).status).toBe(403);

    // 4. ADMIN deletes document
    const deleteRes = await adminAgent
      .delete(`/api/documents/${ownerDocId}`)
      .set('x-csrf-token', adminCsrf);
    expect(deleteRes.status).toBe(200);
    expect((await ownerAgent.get(`/api/documents/${ownerDocId}/view`)).status).toBe(403);

    // 5. ADMIN inspects audit events and verifies chain integrity
    const eventsRes = await adminAgent.get(`/api/audit/events?documentId=${ownerDocId}`);
    expect(eventsRes.status).toBe(200);

    const events = eventsRes.body.events as Array<{
      action: string;
      actorId: string;
      documentId: string | null;
      targetUserId: string | null;
      createdAt: string;
      metadata: Record<string, unknown>;
    }>;

    const grantEvent = events.find(
      (e) => e.action === 'SHARE' && e.actorId === adminId && e.metadata.mode === 'GRANTED',
    );
    expect(grantEvent).toBeDefined();
    expect(grantEvent?.targetUserId).toBe(recipientId);
    expect(grantEvent?.metadata).toMatchObject({
      actedAsAdmin: true,
      documentOwnerId: ownerId,
      previousPermission: null,
      newPermission: 'VIEW',
    });

    const updateEvent = events.find(
      (e) => e.action === 'SHARE' && e.actorId === adminId && e.metadata.mode === 'UPDATED',
    );
    expect(updateEvent).toBeDefined();
    expect(updateEvent?.metadata).toMatchObject({
      actedAsAdmin: true,
      documentOwnerId: ownerId,
      previousPermission: 'VIEW',
      newPermission: 'DOWNLOAD',
    });

    const revokeEvent = events.find((e) => e.action === 'REVOKE' && e.actorId === adminId);
    expect(revokeEvent).toBeDefined();
    expect(revokeEvent?.targetUserId).toBe(recipientId);
    expect(revokeEvent?.metadata).toMatchObject({
      actedAsAdmin: true,
      documentOwnerId: ownerId,
      previousPermission: 'DOWNLOAD',
      newPermission: null,
    });

    const deleteEvent = events.find((e) => e.action === 'DELETE' && e.actorId === adminId);
    expect(deleteEvent).toBeDefined();
    expect(deleteEvent?.metadata).toMatchObject({
      actedAsAdmin: true,
      documentOwnerId: ownerId,
    });

    const allEventsRes = await adminAgent.get('/api/audit/events?action=ADMIN_INSPECT');
    expect(allEventsRes.status).toBe(200);
    const adminInspectEvents = allEventsRes.body.events as Array<{
      actorId: string;
      metadata: Record<string, unknown>;
    }>;
    expect(
      adminInspectEvents.some(
        (e) => e.actorId === adminId && e.metadata.scope === 'ADMIN_OVERVIEW',
      ),
    ).toBe(true);
    expect(
      adminInspectEvents.some(
        (e) => e.actorId === adminId && e.metadata.scope === 'AUDIT_EVENTS',
      ),
    ).toBe(true);

    const verifyRes = await adminAgent.get('/api/audit/verify');
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.verification.valid).toBe(true);
  });
});
