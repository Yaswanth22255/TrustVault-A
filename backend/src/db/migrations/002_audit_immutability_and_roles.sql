-- TrustVault Migration 002: Fail-Safe Audit Immutability & Least-Privilege Runtime Role
-- Fails loudly and rolls back atomically if privileges are insufficient or trustvault_runtime cannot be hardened.

DROP TRIGGER IF EXISTS trg_audit_events_no_truncate ON audit_events;
CREATE TRIGGER trg_audit_events_no_truncate
  BEFORE TRUNCATE ON audit_events
  FOR EACH STATEMENT
  EXECUTE FUNCTION prevent_audit_events_mutation();

-- Create or harden trustvault_runtime role (no silent exception swallowing)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'trustvault_runtime') THEN
    CREATE ROLE trustvault_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  ELSE
    ALTER ROLE trustvault_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
END
$$;

-- Enforce schema and table privileges cleanly
REVOKE CREATE ON SCHEMA public FROM PUBLIC, trustvault_runtime;
GRANT USAGE ON SCHEMA public TO trustvault_runtime;

REVOKE ALL ON users, sessions, documents, document_permissions, audit_events, schema_migrations FROM PUBLIC, trustvault_runtime;

GRANT SELECT, INSERT, UPDATE, DELETE ON users, sessions, documents, document_permissions TO trustvault_runtime;
GRANT SELECT ON schema_migrations TO trustvault_runtime;
GRANT SELECT, INSERT ON audit_events TO trustvault_runtime;

-- Strict post-provisioning validation: verify role attributes, zero inherited memberships, zero table ownership, and exact privileges
DO $$
DECLARE
  r RECORD;
  runtime_oid OID;
  owned_count INT;
  inherited_count INT;
  trigger_count INT;
BEGIN
  SELECT oid, rolsuper, rolcreatedb, rolcreaterole, rolcanlogin, rolbypassrls, rolinherit
  INTO r
  FROM pg_roles
  WHERE rolname = 'trustvault_runtime';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'trustvault_runtime role does not exist after provisioning';
  END IF;

  runtime_oid := r.oid;

  IF r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolcanlogin OR r.rolbypassrls OR r.rolinherit THEN
    RAISE EXCEPTION 'Unsafe role attributes detected on trustvault_runtime (must be NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS)';
  END IF;

  SELECT COUNT(*) INTO inherited_count
  FROM pg_auth_members
  WHERE member = runtime_oid;

  IF inherited_count > 0 THEN
    RAISE EXCEPTION 'trustvault_runtime must not belong to any parent roles (found % memberships)', inherited_count;
  END IF;

  SELECT COUNT(*) INTO owned_count
  FROM pg_tables
  WHERE schemaname = 'public'
    AND tablename IN ('users', 'sessions', 'documents', 'document_permissions', 'audit_events', 'schema_migrations')
    AND tableowner = 'trustvault_runtime';

  IF owned_count > 0 THEN
    RAISE EXCEPTION 'trustvault_runtime must not own application or audit tables (found %)', owned_count;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    JOIN pg_roles o ON o.oid = p.proowner
    WHERE n.nspname = 'public'
      AND p.proname = 'prevent_audit_events_mutation'
      AND o.rolname = 'trustvault_runtime'
  ) THEN
    RAISE EXCEPTION 'trustvault_runtime must not own prevent_audit_events_mutation()';
  END IF;

  IF NOT has_table_privilege('trustvault_runtime', 'audit_events', 'SELECT')
     OR NOT has_table_privilege('trustvault_runtime', 'audit_events', 'INSERT') THEN
    RAISE EXCEPTION 'trustvault_runtime is missing required SELECT/INSERT privileges on audit_events';
  END IF;

  IF has_table_privilege('trustvault_runtime', 'audit_events', 'UPDATE')
     OR has_table_privilege('trustvault_runtime', 'audit_events', 'DELETE')
     OR has_table_privilege('trustvault_runtime', 'audit_events', 'TRUNCATE')
     OR has_table_privilege('trustvault_runtime', 'audit_events', 'REFERENCES')
     OR has_table_privilege('trustvault_runtime', 'audit_events', 'TRIGGER') THEN
    RAISE EXCEPTION 'trustvault_runtime retains prohibited privileges on audit_events';
  END IF;

  IF has_table_privilege('public', 'audit_events', 'UPDATE')
     OR has_table_privilege('public', 'audit_events', 'DELETE')
     OR has_table_privilege('public', 'audit_events', 'TRUNCATE') THEN
    RAISE EXCEPTION 'PUBLIC retains prohibited privileges on audit_events';
  END IF;

  SELECT COUNT(*) INTO trigger_count
  FROM pg_trigger t
  JOIN pg_class c ON c.oid = t.tgrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname = 'audit_events'
    AND t.tgname IN ('trg_audit_events_no_update_delete', 'trg_audit_events_no_truncate')
    AND t.tgenabled <> 'D';

  IF trigger_count <> 2 THEN
    RAISE EXCEPTION 'Required audit_events immutability triggers are missing or disabled (found %)', trigger_count;
  END IF;
END
$$;
