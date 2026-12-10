import type { Database } from './types.js';

export interface RuntimeRoleVerificationReport {
  currentUser: string;
  isSuperuser: boolean;
  ownsAuditTable: boolean;
  canSelectAudit: boolean;
  canInsertAudit: boolean;
  canUpdateAudit: boolean;
  canDeleteAudit: boolean;
  canTruncateAudit: boolean;
  activeAuditTriggers: number;
}

export async function verifyRuntimeRoleLeastPrivilege(
  db: Database,
): Promise<RuntimeRoleVerificationReport> {
  const roleRes = await db.query<{
    current_user: string;
    rolsuper: boolean;
    rolcreatedb: boolean;
    rolcreaterole: boolean;
    rolbypassrls: boolean;
  }>(
    `SELECT current_user, r.rolsuper, r.rolcreatedb, r.rolcreaterole, r.rolbypassrls
     FROM pg_roles r
     WHERE r.rolname = current_user`,
  );

  if (roleRes.rowCount === 0) {
    throw new Error('Unable to inspect current PostgreSQL runtime role');
  }
  const role = roleRes.rows[0];

  const privRes = await db.query<{
    owns_audit: boolean;
    can_select: boolean;
    can_insert: boolean;
    can_update: boolean;
    can_delete: boolean;
    can_truncate: boolean;
    trigger_count: string | number;
  }>(
    `SELECT
       EXISTS (
         SELECT 1 FROM pg_tables
         WHERE schemaname = 'public'
           AND tablename = 'audit_events'
           AND tableowner = current_user
       ) AS owns_audit,
       has_table_privilege(current_user, 'audit_events', 'SELECT') AS can_select,
       has_table_privilege(current_user, 'audit_events', 'INSERT') AS can_insert,
       has_table_privilege(current_user, 'audit_events', 'UPDATE') AS can_update,
       has_table_privilege(current_user, 'audit_events', 'DELETE') AS can_delete,
       has_table_privilege(current_user, 'audit_events', 'TRUNCATE') AS can_truncate,
       (
         SELECT COUNT(*)
         FROM pg_trigger t
         JOIN pg_class c ON c.oid = t.tgrelid
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public'
           AND c.relname = 'audit_events'
           AND t.tgname IN ('trg_audit_events_no_update_delete', 'trg_audit_events_no_truncate')
           AND t.tgenabled <> 'D'
       ) AS trigger_count`,
  );

  const p = privRes.rows[0];
  const report: RuntimeRoleVerificationReport = {
    currentUser: role.current_user,
    isSuperuser: role.rolsuper,
    ownsAuditTable: p.owns_audit,
    canSelectAudit: p.can_select,
    canInsertAudit: p.can_insert,
    canUpdateAudit: p.can_update,
    canDeleteAudit: p.can_delete,
    canTruncateAudit: p.can_truncate,
    activeAuditTriggers: Number(p.trigger_count),
  };

  if (role.rolsuper || role.rolcreatedb || role.rolcreaterole || role.rolbypassrls) {
    throw new Error(
      `Runtime role "${report.currentUser}" has prohibited administrative attributes (rolsuper/rolcreatedb/rolcreaterole/rolbypassrls)`,
    );
  }
  if (report.ownsAuditTable) {
    throw new Error(
      `Runtime role "${report.currentUser}" owns audit_events; production runtime role must not own protected tables`,
    );
  }
  if (!report.canSelectAudit || !report.canInsertAudit) {
    throw new Error(
      `Runtime role "${report.currentUser}" lacks required SELECT/INSERT privileges on audit_events`,
    );
  }
  if (report.canUpdateAudit || report.canDeleteAudit || report.canTruncateAudit) {
    throw new Error(
      `Runtime role "${report.currentUser}" has prohibited UPDATE/DELETE/TRUNCATE privileges on audit_events`,
    );
  }
  if (report.activeAuditTriggers !== 2) {
    throw new Error(
      `Expected 2 enabled audit_events immutability triggers, found ${report.activeAuditTriggers}`,
    );
  }

  return report;
}
