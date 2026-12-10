-- TrustVault Migration 002: Audit TRUNCATE Protection & Runtime Role Separation
-- 1. Block TRUNCATE on audit_events at the statement trigger level (preserving UPDATE/DELETE row triggers).
-- 2. Provision least-privilege runtime role (trustvault_runtime) separate from schema/migration owner.

DROP TRIGGER IF EXISTS trg_audit_events_no_truncate ON audit_events;
CREATE TRIGGER trg_audit_events_no_truncate
  BEFORE TRUNCATE ON audit_events
  FOR EACH STATEMENT
  EXECUTE FUNCTION prevent_audit_events_mutation();

REVOKE UPDATE, DELETE, TRUNCATE ON audit_events FROM PUBLIC;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'trustvault_runtime') THEN
    CREATE ROLE trustvault_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'Skipping trustvault_runtime role creation due to insufficient privileges';
END
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'trustvault_runtime') THEN
    GRANT USAGE ON SCHEMA public TO trustvault_runtime;
    GRANT SELECT, INSERT, UPDATE, DELETE ON users, sessions, documents, document_permissions TO trustvault_runtime;
    GRANT SELECT ON schema_migrations TO trustvault_runtime;
    REVOKE ALL ON audit_events FROM trustvault_runtime;
    GRANT SELECT, INSERT ON audit_events TO trustvault_runtime;
  END IF;
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'Skipping trustvault_runtime privilege grants due to insufficient privileges';
END
$$;
