import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../../src/services/auditService.js';
import { createTestHarness, type TestHarness } from '../helpers/testDb.js';

interface UserSession {
  id: string;
  email: string;
  agent: ReturnType<typeof request.agent>;
  csrfToken: string;
}

const VALID_PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<<>>\n%%EOF\n');
const VALID_TEXT_BYTES = Buffer.from('Confidential TrustVault Q4 Security Brief.\nDo not distribute.');

async function registerAndLogin(
  app: TestHarness['app'],
  email: string,
  displayName: string,
  password = 'StrongPassword!2026',
): Promise<UserSession> {
  const agent = request.agent(app);
  const regRes = await agent.post('/api/auth/register').send({
    email,
    displayName,
    password,
    role: 'ADMIN', // Attempt privilege escalation on signup (must be ignored!)
  });
  expect(regRes.status).toBe(201);
  expect(regRes.body.user.role).toBe('USER');
  expect(regRes.body.user.password_hash).toBeUndefined();

  const loginRes = await agent.post('/api/auth/login').send({ email, password });
  expect(loginRes.status).toBe(200);
  expect(loginRes.body.csrfToken).toBeTruthy();

  return {
    id: loginRes.body.user.id,
    email,
    agent,
    csrfToken: loginRes.body.csrfToken,
  };
}

describe('TrustVault Security Gates (Auth, G1, G2, G3, G4, G5)', () => {
  let harness: TestHarness;
  let userA: UserSession;
  let userB: UserSession;
  let userC: UserSession;

  beforeAll(async () => {
    harness = await createTestHarness();
    userA = await registerAndLogin(harness.app, 'alice@trustvault.test', 'Alice Owner');
    userB = await registerAndLogin(harness.app, 'bob@trustvault.test', 'Bob Recipient');
    userC = await registerAndLogin(harness.app, 'charlie@trustvault.test', 'Charlie Outsider');
  });

  afterAll(async () => {
    await harness.cleanup();
  });

  describe('Module A — Authentication, Cookies, CSRF, and Privilege Escalation', () => {
    it('denies unauthenticated access to documents and audit endpoints (401)', async () => {
      const anon = request(harness.app);
      const r1 = await anon.get('/api/documents/mine');
      const r2 = await anon.get(`/api/documents/${crypto.randomUUID()}/view`);
      const r3 = await anon.get('/api/audit/events');
      expect(r1.status).toBe(401);
      expect(r2.status).toBe(401);
      expect(r3.status).toBe(401);
    });

    it('rejects invalid login attempts without creating LOGIN audit events', async () => {
      const beforeRes = await harness.db.query<{ cnt: string }>(
        "SELECT COUNT(*) AS cnt FROM audit_events WHERE action = 'LOGIN'",
      );
      const beforeCount = Number(beforeRes.rows[0].cnt);

      const badPass = await request(harness.app).post('/api/auth/login').send({
        email: 'alice@trustvault.test',
        password: 'WrongPassword123!',
      });
      expect(badPass.status).toBe(401);

      const badUser = await request(harness.app).post('/api/auth/login').send({
        email: 'nobody@trustvault.test',
        password: 'WrongPassword123!',
      });
      expect(badUser.status).toBe(401);

      const afterRes = await harness.db.query<{ cnt: string }>(
        "SELECT COUNT(*) AS cnt FROM audit_events WHERE action = 'LOGIN'",
      );
      expect(Number(afterRes.rows[0].cnt)).toBe(beforeCount);
    });

    it('blocks mutating requests missing or forging X-CSRF-Token (403)', async () => {
      const noCsrf = await userA.agent
        .post('/api/documents')
        .attach('file', VALID_TEXT_BYTES, 'nocsrf.txt');
      expect(noCsrf.status).toBe(403);

      const badCsrf = await userA.agent
        .post('/api/documents')
        .set('X-CSRF-Token', 'forged-token')
        .attach('file', VALID_TEXT_BYTES, 'badcsrf.txt');
      expect(badCsrf.status).toBe(403);
    });

    it('invalidates session immediately on logout and blocks expired sessions', async () => {
      const anonSession = await request(harness.app).get('/api/auth/session');
      expect(anonSession.status).toBe(200);
      expect(anonSession.body).toEqual({ authenticated: false, user: null });

      const tempUser = await registerAndLogin(harness.app, 'temp@trustvault.test', 'Temp User');

      const okMe = await tempUser.agent.get('/api/auth/me');
      expect(okMe.status).toBe(200);
      const okSession = await tempUser.agent.get('/api/auth/session');
      expect(okSession.status).toBe(200);
      expect(okSession.body.authenticated).toBe(true);
      expect(okSession.body.user.email).toBe('temp@trustvault.test');

      const logoutRes = await tempUser.agent
        .post('/api/auth/logout')
        .set('X-CSRF-Token', tempUser.csrfToken);
      expect(logoutRes.status).toBe(200);

      const afterLogout = await tempUser.agent.get('/api/auth/me');
      expect(afterLogout.status).toBe(401);
      const afterLogoutSession = await tempUser.agent.get('/api/auth/session');
      expect(afterLogoutSession.status).toBe(200);
      expect(afterLogoutSession.body).toEqual({ authenticated: false, user: null });

      // Simulate session expiration in DB
      const temp2 = await registerAndLogin(harness.app, 'exp@trustvault.test', 'Exp User');
      await harness.db.query(
        "UPDATE sessions SET expires_at = now() - interval '1 minute' WHERE user_id = $1",
        [temp2.id],
      );
      const expiredRes = await temp2.agent.get('/api/auth/me');
      expect(expiredRes.status).toBe(401);
      const expiredSession = await temp2.agent.get('/api/auth/session');
      expect(expiredSession.status).toBe(200);
      expect(expiredSession.body).toEqual({ authenticated: false, user: null });
    });

    it('rejects dangerous file uploads (HTML/SVG/EXE disguised as safe types)', async () => {
      const htmlUpload = await userA.agent
        .post('/api/documents')
        .set('X-CSRF-Token', userA.csrfToken)
        .attach('file', Buffer.from('<html><script>alert(1)</script></html>'), 'xss.html');
      expect(htmlUpload.status).toBe(400);

      const exeAsTxt = await userA.agent
        .post('/api/documents')
        .set('X-CSRF-Token', userA.csrfToken)
        .attach('file', Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03]), 'malware.txt');
      expect(exeAsTxt.status).toBe(400);

      const spoofedPdf = await userA.agent
        .post('/api/documents')
        .set('X-CSRF-Token', userA.csrfToken)
        .attach('file', Buffer.from('not really a pdf'), 'fake.pdf');
      expect(spoofedPdf.status).toBe(400);
    });
  });

  describe('G1 — Server-Side Authorisation & Zero Public Storage Exposure', () => {
    let privateDocId: string;

    beforeAll(async () => {
      const up = await userA.agent
        .post('/api/documents')
        .set('X-CSRF-Token', userA.csrfToken)
        .field('ownerId', userB.id) // Attempt owner spoofing on upload (must be ignored!)
        .attach('file', VALID_PDF_BYTES, '../../etc/passwd-secret-report.pdf');

      expect(up.status).toBe(201);
      privateDocId = up.body.document.id;
      expect(up.body.document.ownerId).toBe(userA.id);
      expect(up.body.document.storageKey).toBeUndefined();
      expect(up.body.document.storage_key).toBeUndefined();
    });

    it('denies unauthorised User B from viewing, downloading, or reading metadata by document ID', async () => {
      const meta = await userB.agent.get(`/api/documents/${privateDocId}`);
      expect(meta.status).toBe(403);

      const view = await userB.agent.get(`/api/documents/${privateDocId}/view`);
      expect(view.status).toBe(403);

      const dl = await userB.agent.get(`/api/documents/${privateDocId}/download`);
      expect(dl.status).toBe(403);
    });

    it('returns uniform non-disclosing 403 for manipulated or nonexistent document IDs', async () => {
      const fakeId = crypto.randomUUID();
      const viewFake = await userB.agent.get(`/api/documents/${fakeId}/view`);
      const viewReal = await userB.agent.get(`/api/documents/${privateDocId}/view`);
      expect(viewFake.status).toBe(403);
      expect(viewReal.status).toBe(403);
      expect(viewFake.body.error.message).toBe(viewReal.body.error.message);

      const badUuid = await userB.agent.get('/api/documents/not-a-uuid/view');
      expect(badUuid.status).toBe(403);
    });

    it('never exposes raw storage paths via static routes', async () => {
      const dbRow = await harness.db.query<{ storage_key: string }>(
        'SELECT storage_key FROM documents WHERE id = $1',
        [privateDocId],
      );
      const storageKey = dbRow.rows[0].storage_key;
      expect(storageKey).not.toContain('passwd-secret-report');

      const directHit1 = await userB.agent.get(`/${storageKey}`);
      const directHit2 = await userB.agent.get(`/.private_storage/${storageKey}`);
      expect([404, 403]).toContain(directHit1.status);
      expect([404, 403]).toContain(directHit2.status);
    });
  });

  describe('G3 — Permission-Level Enforcement (VIEW vs DOWNLOAD)', () => {
    let docId: string;

    beforeAll(async () => {
      const up = await userA.agent
        .post('/api/documents')
        .set('X-CSRF-Token', userA.csrfToken)
        .attach('file', VALID_TEXT_BYTES, 'g3-contract.txt');
      expect(up.status).toBe(201);
      docId = up.body.document.id;
    });

    it('allows VIEW recipient to view inline but blocks download (403)', async () => {
      const share = await userA.agent
        .post(`/api/documents/${docId}/permissions`)
        .set('X-CSRF-Token', userA.csrfToken)
        .send({ recipientId: userB.id, permission: 'VIEW' });
      expect(share.status).toBe(201);

      const viewRes = await userB.agent.get(`/api/documents/${docId}/view`);
      expect(viewRes.status).toBe(200);
      expect(viewRes.headers['content-disposition']).toMatch(/^inline;/);
      expect(viewRes.headers['cache-control']).toContain('no-store');

      const dlRes = await userB.agent.get(`/api/documents/${docId}/download`);
      expect(dlRes.status).toBe(403);
    });

    it('prevents duplicate identical active share and allows upgrading VIEW -> DOWNLOAD cleanly', async () => {
      const dupRes = await userA.agent
        .post(`/api/documents/${docId}/permissions`)
        .set('X-CSRF-Token', userA.csrfToken)
        .send({ recipientId: userB.id, permission: 'VIEW' });
      expect(dupRes.status).toBe(409);

      const upgradeRes = await userA.agent
        .post(`/api/documents/${docId}/permissions`)
        .set('X-CSRF-Token', userA.csrfToken)
        .send({ recipientId: userB.id, permission: 'DOWNLOAD' });
      expect(upgradeRes.status).toBe(201);
      expect(upgradeRes.body.permission.permission).toBe('DOWNLOAD');

      const dlRes = await userB.agent.get(`/api/documents/${docId}/download`);
      expect(dlRes.status).toBe(200);
      expect(dlRes.headers['content-disposition']).toMatch(/^attachment;/);
    });

    it('allows owner both VIEW and DOWNLOAD', async () => {
      const v = await userA.agent.get(`/api/documents/${docId}/view`);
      const d = await userA.agent.get(`/api/documents/${docId}/download`);
      expect(v.status).toBe(200);
      expect(d.status).toBe(200);
    });
  });

  describe('G2 — Immediate Access Revocation', () => {
    it('immediately denies view, download, and metadata after owner revokes access', async () => {
      const up = await userA.agent
        .post('/api/documents')
        .set('X-CSRF-Token', userA.csrfToken)
        .attach('file', VALID_PDF_BYTES, 'g2-board-deck.pdf');
      const docId = up.body.document.id;

      await userA.agent
        .post(`/api/documents/${docId}/permissions`)
        .set('X-CSRF-Token', userA.csrfToken)
        .send({ recipientId: userB.id, permission: 'DOWNLOAD' });

      // User B accesses successfully before revocation
      const viewBefore = await userB.agent.get(`/api/documents/${docId}/view`);
      const dlBefore = await userB.agent.get(`/api/documents/${docId}/download`);
      expect(viewBefore.status).toBe(200);
      expect(dlBefore.status).toBe(200);

      // Owner revokes immediately
      const revokeRes = await userA.agent
        .delete(`/api/documents/${docId}/permissions/${userB.id}`)
        .set('X-CSRF-Token', userA.csrfToken);
      expect(revokeRes.status).toBe(200);

      // Exact same endpoints & document ID must fail immediately with 403
      const viewAfter = await userB.agent.get(`/api/documents/${docId}/view`);
      const dlAfter = await userB.agent.get(`/api/documents/${docId}/download`);
      const metaAfter = await userB.agent.get(`/api/documents/${docId}`);
      expect(viewAfter.status).toBe(403);
      expect(dlAfter.status).toBe(403);
      expect(metaAfter.status).toBe(403);
    });
  });

  describe('G4 — Owner-Only Controls & IDOR Prevention', () => {
    it('rejects share, permission list, revoke, and delete by non-owners (including DOWNLOAD recipients)', async () => {
      const up = await userA.agent
        .post('/api/documents')
        .set('X-CSRF-Token', userA.csrfToken)
        .attach('file', VALID_TEXT_BYTES, 'g4-owned.txt');
      const docId = up.body.document.id;

      // Grant DOWNLOAD to User B
      await userA.agent
        .post(`/api/documents/${docId}/permissions`)
        .set('X-CSRF-Token', userA.csrfToken)
        .send({ recipientId: userB.id, permission: 'DOWNLOAD' });

      // User B attempts to list permissions, share with User C, spoof ownerId, revoke, or delete
      const listPerms = await userB.agent.get(`/api/documents/${docId}/permissions`);
      expect(listPerms.status).toBe(403);

      const reshare = await userB.agent
        .post(`/api/documents/${docId}/permissions`)
        .set('X-CSRF-Token', userB.csrfToken)
        .send({ recipientId: userC.id, permission: 'VIEW', ownerId: userB.id });
      expect(reshare.status).toBe(403);

      const revokeSelf = await userB.agent
        .delete(`/api/documents/${docId}/permissions/${userB.id}`)
        .set('X-CSRF-Token', userB.csrfToken);
      expect(revokeSelf.status).toBe(403);

      const deleteAttempt = await userB.agent
        .delete(`/api/documents/${docId}`)
        .set('X-CSRF-Token', userB.csrfToken)
        .send({ ownerId: userB.id });
      expect(deleteAttempt.status).toBe(403);

      // Outsider User C also blocked from deleting
      const outsiderDelete = await userC.agent
        .delete(`/api/documents/${docId}`)
        .set('X-CSRF-Token', userC.csrfToken);
      expect(outsiderDelete.status).toBe(403);

      // Owner CAN delete, and subsequent access fails
      const ownerDelete = await userA.agent
        .delete(`/api/documents/${docId}`)
        .set('X-CSRF-Token', userA.csrfToken);
      expect(ownerDelete.status).toBe(200);

      const postDeleteView = await userB.agent.get(`/api/documents/${docId}/view`);
      expect(postDeleteView.status).toBe(403);
    });
  });

  describe('G5 — Append-Only, Tamper-Evident Audit Chain & Concurrency', () => {
    it('records exact 1:1 audit events for all actions, blocks failed actions, and verifies hash chain', async () => {
      const up = await userA.agent
        .post('/api/documents')
        .set('X-CSRF-Token', userA.csrfToken)
        .attach('file', VALID_TEXT_BYTES, 'g5-audited.txt');
      const docId = up.body.document.id;

      await userA.agent
        .post(`/api/documents/${docId}/permissions`)
        .set('X-CSRF-Token', userA.csrfToken)
        .send({ recipientId: userB.id, permission: 'VIEW' });

      await userB.agent.get(`/api/documents/${docId}/view`);
      // Failed download attempt must NOT emit a DOWNLOAD audit event
      const failedDl = await userB.agent.get(`/api/documents/${docId}/download`);
      expect(failedDl.status).toBe(403);

      await userA.agent
        .delete(`/api/documents/${docId}/permissions/${userB.id}`)
        .set('X-CSRF-Token', userA.csrfToken);

      const eventsRes = await userA.agent.get(`/api/audit/events?documentId=${docId}`);
      expect(eventsRes.status).toBe(200);
      const actions = eventsRes.body.events.map((e: { action: string }) => e.action);
      expect(actions).toEqual(['REVOKE', 'VIEW', 'SHARE', 'UPLOAD']);

      // Explicit LOGIN audit-event assertion (F-09)
      const loginEventsRes = await userA.agent.get('/api/audit/events?action=LOGIN');
      expect(loginEventsRes.status).toBe(200);
      expect(
        loginEventsRes.body.events.some(
          (e: { action: string; actorId: string | null }) =>
            e.action === 'LOGIN' && e.actorId === userA.id,
        ),
      ).toBe(true);

      // Owner deletes document and verifies explicit DELETE audit event (F-09)
      const deleteDocRes = await userA.agent
        .delete(`/api/documents/${docId}`)
        .set('X-CSRF-Token', userA.csrfToken);
      expect(deleteDocRes.status).toBe(200);

      const postDeleteEventsRes = await userA.agent.get(`/api/audit/events?documentId=${docId}`);
      expect(postDeleteEventsRes.status).toBe(200);
      const postDeleteActions = postDeleteEventsRes.body.events.map((e: { action: string }) => e.action);
      expect(postDeleteActions).toEqual(['DELETE', 'REVOKE', 'VIEW', 'SHARE', 'UPLOAD']);

      // Application exposes no mutation endpoints on /api/audit
      const putAudit = await userA.agent
        .put(`/api/audit/events/${eventsRes.body.events[0].id}`)
        .set('X-CSRF-Token', userA.csrfToken)
        .send({ action: 'LOGIN' });
      expect(putAudit.status).toBe(404);

      const delAudit = await userA.agent
        .delete(`/api/audit/events/${eventsRes.body.events[0].id}`)
        .set('X-CSRF-Token', userA.csrfToken);
      expect(delAudit.status).toBe(404);

      const verifyRes = await userA.agent.get('/api/audit/verify');
      expect(verifyRes.status).toBe(200);
      expect(verifyRes.body.verification.valid).toBe(true);
    });

    it('serializes concurrent uploads and views without missing or broken hash chain links', async () => {
      const up = await userA.agent
        .post('/api/documents')
        .set('X-CSRF-Token', userA.csrfToken)
        .attach('file', VALID_TEXT_BYTES, 'g5-concurrent.txt');
      const docId = up.body.document.id;

      await userA.agent
        .post(`/api/documents/${docId}/permissions`)
        .set('X-CSRF-Token', userA.csrfToken)
        .send({ recipientId: userB.id, permission: 'VIEW' });

      const beforeRes = await harness.db.query<{ cnt: string }>(
        "SELECT COUNT(*) AS cnt FROM audit_events WHERE document_id = $1 AND action = 'VIEW'",
        [docId],
      );
      expect(Number(beforeRes.rows[0].cnt)).toBe(0);

      // Fire 10 concurrent VIEW requests simultaneously
      const responses = await Promise.all(
        Array.from({ length: 10 }, () => userB.agent.get(`/api/documents/${docId}/view`)),
      );
      for (const r of responses) {
        expect(r.status).toBe(200);
      }

      const afterRes = await harness.db.query<{ cnt: string }>(
        "SELECT COUNT(*) AS cnt FROM audit_events WHERE document_id = $1 AND action = 'VIEW'",
        [docId],
      );
      expect(Number(afterRes.rows[0].cnt)).toBe(10);

      const verifyRes = await userA.agent.get('/api/audit/verify');
      expect(verifyRes.body.verification.valid).toBe(true);
    });

    it('enforces least-privilege trustvault_runtime role restrictions on audit_events', async () => {
      await harness.db.withTransaction(async (tx) => {
        await tx.query('SET LOCAL ROLE trustvault_runtime');

        // Runtime role can read audit_events
        const countRes = await tx.query<{ cnt: string }>('SELECT COUNT(*) AS cnt FROM audit_events');
        expect(Number(countRes.rows[0].cnt)).toBeGreaterThan(0);

        // Runtime role has INSERT privilege on audit_events (rolled back via savepoint to keep chain clean)
        await tx.query('SAVEPOINT sp_insert');
        const tailRes = await tx.query<{ seq: string; event_hash: string }>(
          'SELECT seq, event_hash FROM audit_events ORDER BY seq DESC LIMIT 1',
        );
        await tx.query(
          `INSERT INTO audit_events (seq, id, actor_id, action, document_id, target_user_id, created_at, metadata_json, previous_hash, event_hash)
           VALUES ($1, $2, NULL, 'LOGIN', NULL, NULL, now(), '{}', $3, $4)`,
          [
            Number(tailRes.rows[0].seq) + 1,
            crypto.randomUUID(),
            tailRes.rows[0].event_hash,
            'a'.repeat(64),
          ],
        );
        await tx.query('ROLLBACK TO SAVEPOINT sp_insert');

        // Runtime role must be denied UPDATE, DELETE, TRUNCATE, and DDL trigger alteration
        for (const stmt of [
          "UPDATE audit_events SET action = 'DELETE' WHERE seq = 1",
          'DELETE FROM audit_events WHERE seq = 1',
          'TRUNCATE TABLE audit_events',
          'ALTER TABLE audit_events DISABLE TRIGGER ALL',
        ]) {
          await tx.query('SAVEPOINT sp_deny');
          await expect(tx.query(stmt)).rejects.toThrow();
          await tx.query('ROLLBACK TO SAVEPOINT sp_deny');
        }
      });
    });

    it('enforces database-level immutability triggers (UPDATE, DELETE, TRUNCATE) and detects out-of-band tampering', async () => {
      // 1. Triggers must block UPDATE, DELETE, and TRUNCATE even for the table owner
      await expect(
        harness.db.query("UPDATE audit_events SET action = 'DELETE' WHERE seq = 1"),
      ).rejects.toThrow(/append-only/i);

      await expect(
        harness.db.query('DELETE FROM audit_events WHERE seq = 1'),
      ).rejects.toThrow(/append-only/i);

      await expect(
        harness.db.query('TRUNCATE TABLE audit_events'),
      ).rejects.toThrow(/append-only/i);

      // 2. Simulate privileged DBA disabling trigger and mutating metadata
      await harness.db.exec('ALTER TABLE audit_events DISABLE TRIGGER trg_audit_events_no_update_delete');
      await harness.db.query(
        `UPDATE audit_events SET metadata_json = '{"tampered":true}' WHERE seq = 2`,
      );
      await harness.db.exec('ALTER TABLE audit_events ENABLE TRIGGER trg_audit_events_no_update_delete');

      const auditService = new AuditService();
      const verification = await auditService.verifyChain(harness.db);
      expect(verification.valid).toBe(false);
      expect(verification.firstInvalidSeq).toBe(2);
      expect(verification.reason).toMatch(/tampering detected/i);
    });
  });
});
