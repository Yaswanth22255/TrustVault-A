-- TrustVault Migration 003: Add ADMIN_INSPECT audit action for administrator oversight auditing

DO $$
DECLARE
  c_name TEXT;
BEGIN
  SELECT conname INTO c_name
  FROM pg_constraint
  WHERE conrelid = 'audit_events'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) ILIKE '%action%';

  IF c_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE audit_events DROP CONSTRAINT %I', c_name);
  END IF;
END
$$;

ALTER TABLE audit_events
  ADD CONSTRAINT chk_audit_events_action
  CHECK (action IN ('LOGIN', 'UPLOAD', 'SHARE', 'REVOKE', 'VIEW', 'DOWNLOAD', 'DELETE', 'ADMIN_INSPECT'));
