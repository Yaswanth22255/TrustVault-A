import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { runMigrations } from '../../src/db/migrate.js';
import { PgliteDatabase } from '../../src/db/pgliteDatabase.js';
import { verifyRuntimeRoleLeastPrivilege } from '../../src/db/roleVerification.js';
import { LocalPrivateStorage } from '../../src/storage/localPrivateStorage.js';

describe('P1 (F-01) — Audit Immutability, Fail-Safe Migration 002 & Runtime Role Separation', () => {
  it('fails safely when migration 002 lacks privileges, does not record it, and retries cleanly', async () => {
    const db = new PgliteDatabase();
    try {
      // Bootstrap schema_migrations + 001 only
      await db.exec(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          filename VARCHAR(255) PRIMARY KEY,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
      `);
      const sql001 = await fs.readFile(
        path.resolve('src/db/migrations/001_initial_schema.sql'),
        'utf8',
      );
      await db.exec(sql001);
      await db.query(
        "INSERT INTO schema_migrations (filename) VALUES ('001_initial_schema.sql')",
      );

      // Create an unprivileged role that cannot alter audit_events or create roles
      await db.exec(`
        CREATE ROLE weak_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
        GRANT USAGE ON SCHEMA public TO weak_migrator;
        GRANT SELECT, INSERT ON schema_migrations TO weak_migrator;
      `);

      await db.exec('SET ROLE weak_migrator');
      await expect(runMigrations(db)).rejects.toThrow();
      await db.exec('RESET ROLE');

      // Migration 002 must NOT be recorded as applied
      const appliedAfterFail = await db.query<{ filename: string }>(
        'SELECT filename FROM schema_migrations ORDER BY filename ASC',
      );
      expect(appliedAfterFail.rows.map((r) => r.filename)).toEqual(['001_initial_schema.sql']);

      // Retry as schema owner succeeds cleanly
      const newlyApplied = await runMigrations(db);
      expect(newlyApplied).toEqual([
        '002_audit_immutability_and_roles.sql',
        '003_admin_audit_actions.sql',
      ]);

      const appliedAfterRetry = await db.query<{ filename: string }>(
        'SELECT filename FROM schema_migrations ORDER BY filename ASC',
      );
      expect(appliedAfterRetry.rows.map((r) => r.filename)).toEqual([
        '001_initial_schema.sql',
        '002_audit_immutability_and_roles.sql',
        '003_admin_audit_actions.sql',
      ]);
    } finally {
      await db.close();
    }
  }, 15000);

  it('hardens pre-existing trustvault_runtime with unsafe attributes and rejects inherited/owner misconfigurations', async () => {
    // Case A: Pre-existing trustvault_runtime with SUPERUSER/LOGIN/etc. gets safely stripped
    const dbFix = new PgliteDatabase();
    try {
      await dbFix.exec(
        'CREATE ROLE trustvault_runtime SUPERUSER CREATEDB CREATEROLE LOGIN INHERIT BYPASSRLS',
      );
      const applied = await runMigrations(dbFix);
      expect(applied).toContain('002_audit_immutability_and_roles.sql');

      const roleCheck = await dbFix.query<{
        rolsuper: boolean;
        rolcreatedb: boolean;
        rolcreaterole: boolean;
        rolcanlogin: boolean;
        rolbypassrls: boolean;
        rolinherit: boolean;
      }>(
        "SELECT rolsuper, rolcreatedb, rolcreaterole, rolcanlogin, rolbypassrls, rolinherit FROM pg_roles WHERE rolname = 'trustvault_runtime'",
      );
      expect(roleCheck.rows[0]).toEqual({
        rolsuper: false,
        rolcreatedb: false,
        rolcreaterole: false,
        rolcanlogin: false,
        rolbypassrls: false,
        rolinherit: false,
      });
    } finally {
      await dbFix.close();
    }

    // Case B: Pre-existing trustvault_runtime with inherited role membership is rejected & rolled back
    const dbMember = new PgliteDatabase();
    try {
      await dbMember.exec(`
        CREATE ROLE privileged_parent NOLOGIN;
        CREATE ROLE trustvault_runtime NOLOGIN IN ROLE privileged_parent;
      `);
      await expect(runMigrations(dbMember)).rejects.toThrow(/must not belong to any parent roles/i);
      const applied = await dbMember.query<{ filename: string }>(
        'SELECT filename FROM schema_migrations ORDER BY filename ASC',
      );
      expect(applied.rows.map((r) => r.filename)).toEqual(['001_initial_schema.sql']);
    } finally {
      await dbMember.close();
    }

    // Case C: Pre-existing trustvault_runtime owning audit_events is rejected & rolled back
    const dbOwner = new PgliteDatabase();
    try {
      await dbOwner.exec(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          filename VARCHAR(255) PRIMARY KEY,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
      `);
      const sql001 = await fs.readFile(
        path.resolve('src/db/migrations/001_initial_schema.sql'),
        'utf8',
      );
      await dbOwner.exec(sql001);
      await dbOwner.query(
        "INSERT INTO schema_migrations (filename) VALUES ('001_initial_schema.sql')",
      );
      await dbOwner.exec(`
        CREATE ROLE trustvault_runtime NOLOGIN;
        ALTER TABLE audit_events OWNER TO trustvault_runtime;
      `);

      await expect(runMigrations(dbOwner)).rejects.toThrow(/must not own application or audit tables/i);
      const migs = await dbOwner.query<{ filename: string }>(
        'SELECT filename FROM schema_migrations',
      );
      expect(migs.rows.map((r) => r.filename)).toEqual(['001_initial_schema.sql']);
    } finally {
      await dbOwner.close();
    }
  }, 15000);

  it('rejects overly-privileged runtime roles and executes full app workflows under least-privilege trustvault_app', async () => {
    process.env.NODE_ENV = 'test';
    process.env.DISABLE_RATE_LIMIT_FOR_TESTS = 'true';

    const storageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'tv-runtime-role-'));
    const db = new PgliteDatabase();

    try {
      await runMigrations(db);

      // Owner/superuser role must fail runtime role verification
      await expect(verifyRuntimeRoleLeastPrivilege(db)).rejects.toThrow(/prohibited administrative attributes/i);

      // Provision trustvault_app inheriting trustvault_runtime (as documented in README.md)
      await db.exec(`
        CREATE ROLE trustvault_app LOGIN PASSWORD 'TestRuntimePass!2026'
        NOSUPERUSER NOCREATEDB NOCREATEROLE INHERIT IN ROLE trustvault_runtime;
      `);

      // Switch session to trustvault_app so the entire app runs strictly as least-privilege runtime role
      await db.exec('SET ROLE trustvault_app');

      const report = await verifyRuntimeRoleLeastPrivilege(db);
      expect(report.currentUser).toBe('trustvault_app');
      expect(report.isSuperuser).toBe(false);
      expect(report.ownsAuditTable).toBe(false);
      expect(report.canSelectAudit).toBe(true);
      expect(report.canInsertAudit).toBe(true);
      expect(report.canUpdateAudit).toBe(false);
      expect(report.canDeleteAudit).toBe(false);
      expect(report.canTruncateAudit).toBe(false);
      expect(report.activeAuditTriggers).toBe(2);

      // Runtime connection cannot tamper with audit_events or triggers
      for (const forbiddenSql of [
        "UPDATE audit_events SET action = 'DELETE'",
        'DELETE FROM audit_events',
        'TRUNCATE TABLE audit_events',
        'ALTER TABLE audit_events DISABLE TRIGGER ALL',
      ]) {
        await expect(db.query(forbiddenSql)).rejects.toThrow();
      }

      // Attempting self-GRANT without GRANT OPTION must not escalate privileges (PostgreSQL no-op warning)
      await db.query('GRANT ALL ON audit_events TO trustvault_app').catch(() => undefined);
      const afterGrantCheck = await verifyRuntimeRoleLeastPrivilege(db);
      expect(afterGrantCheck.canUpdateAudit).toBe(false);
      expect(afterGrantCheck.canDeleteAudit).toBe(false);
      expect(afterGrantCheck.canTruncateAudit).toBe(false);

      // Run complete application workflows under trustvault_app
      const cfg = loadConfig({
        NODE_ENV: 'test',
        STORAGE_PROVIDER: 'local',
        STORAGE_LOCAL_DIR: storageDir,
        COOKIE_SECURE: 'false',
        SERVE_FRONTEND: 'false',
      });
      const app = createApp({ config: cfg, db, storage: new LocalPrivateStorage(storageDir) });

      const alice = request.agent(app);
      const bob = request.agent(app);

      await alice.post('/api/auth/register').send({
        email: 'alice-rt@trustvault.test',
        displayName: 'Alice Runtime',
        password: 'StrongPassword!2026',
      });
      await bob.post('/api/auth/register').send({
        email: 'bob-rt@trustvault.test',
        displayName: 'Bob Runtime',
        password: 'StrongPassword!2026',
      });

      const loginA = await alice.post('/api/auth/login').send({
        email: 'alice-rt@trustvault.test',
        password: 'StrongPassword!2026',
      });
      const loginB = await bob.post('/api/auth/login').send({
        email: 'bob-rt@trustvault.test',
        password: 'StrongPassword!2026',
      });
      expect(loginA.status).toBe(200);
      expect(loginB.status).toBe(200);

      const csrfA = loginA.body.csrfToken;
      const bobId = loginB.body.user.id;

      const up = await alice
        .post('/api/documents')
        .set('X-CSRF-Token', csrfA)
        .attach('file', Buffer.from('Runtime role verified payload'), 'runtime-doc.txt');
      expect(up.status).toBe(201);
      const docId = up.body.document.id;

      const share = await alice
        .post(`/api/documents/${docId}/permissions`)
        .set('X-CSRF-Token', csrfA)
        .send({ recipientId: bobId, permission: 'VIEW' });
      expect(share.status).toBe(201);

      const bobView = await bob.get(`/api/documents/${docId}/view`);
      expect(bobView.status).toBe(200);
      expect(bobView.text).toBe('Runtime role verified payload');

      const bobDlDenied = await bob.get(`/api/documents/${docId}/download`);
      expect(bobDlDenied.status).toBe(403);

      const revoke = await alice
        .delete(`/api/documents/${docId}/permissions/${bobId}`)
        .set('X-CSRF-Token', csrfA);
      expect(revoke.status).toBe(200);

      const bobAfterRevoke = await bob.get(`/api/documents/${docId}/view`);
      expect(bobAfterRevoke.status).toBe(403);

      const del = await alice.delete(`/api/documents/${docId}`).set('X-CSRF-Token', csrfA);
      expect(del.status).toBe(200);

      const verifyRes = await alice.get('/api/audit/verify');
      expect(verifyRes.status).toBe(200);
      expect(verifyRes.body.verification.valid).toBe(true);
      expect(verifyRes.body.verification.checkedEvents).toBe(7); // 2 LOGIN + UPLOAD + SHARE + VIEW + REVOKE + DELETE
    } finally {
      await db.exec('RESET ROLE').catch(() => undefined);
      await db.close();
      await fs.rm(storageDir, { recursive: true, force: true });
    }
  });
});
