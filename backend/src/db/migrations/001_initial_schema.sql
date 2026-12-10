-- TrustVault Initial Schema Migration (001)
-- Enforces relational integrity, partial unique active shares, and append-only audit immutability.

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY,
  email VARCHAR(320) NOT NULL UNIQUE,
  display_name VARCHAR(120) NOT NULL,
  password_hash TEXT NOT NULL,
  role VARCHAR(16) NOT NULL DEFAULT 'USER' CHECK (role IN ('USER', 'ADMIN')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  id UUID PRIMARY KEY,
  token_hash CHAR(64) NOT NULL UNIQUE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf_secret CHAR(64) NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ NULL,
  ip_address VARCHAR(64) NULL,
  user_agent TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS documents (
  id UUID PRIMARY KEY,
  owner_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  original_filename VARCHAR(255) NOT NULL,
  mime_type VARCHAR(127) NOT NULL,
  size_bytes BIGINT NOT NULL CHECK (size_bytes > 0),
  sha256_checksum CHAR(64) NOT NULL,
  storage_key VARCHAR(255) NOT NULL UNIQUE,
  deleted_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_documents_owner_active ON documents (owner_id, deleted_at, created_at DESC);

CREATE TABLE IF NOT EXISTS document_permissions (
  id UUID PRIMARY KEY,
  document_id UUID NOT NULL REFERENCES documents(id) ON DELETE RESTRICT,
  recipient_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  granted_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  permission VARCHAR(16) NOT NULL CHECK (permission IN ('VIEW', 'DOWNLOAD')),
  status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'REVOKED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at TIMESTAMPTZ NULL,
  revoked_by UUID NULL REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT chk_no_self_share CHECK (granted_by <> recipient_id)
);

-- Guarantees at DB level that a document cannot have duplicate or conflicting active shares for one recipient.
CREATE UNIQUE INDEX IF NOT EXISTS uq_active_document_recipient
  ON document_permissions (document_id, recipient_id)
  WHERE status = 'ACTIVE';

CREATE INDEX IF NOT EXISTS idx_doc_perms_recipient_active
  ON document_permissions (recipient_id, status, document_id);

CREATE INDEX IF NOT EXISTS idx_doc_perms_document_status
  ON document_permissions (document_id, status);

CREATE TABLE IF NOT EXISTS audit_events (
  seq BIGINT NOT NULL UNIQUE,
  id UUID PRIMARY KEY,
  actor_id UUID NULL REFERENCES users(id) ON DELETE RESTRICT,
  action VARCHAR(16) NOT NULL CHECK (action IN ('LOGIN', 'UPLOAD', 'SHARE', 'REVOKE', 'VIEW', 'DOWNLOAD', 'DELETE')),
  document_id UUID NULL REFERENCES documents(id) ON DELETE RESTRICT,
  target_user_id UUID NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL,
  metadata_json TEXT NOT NULL,
  previous_hash CHAR(64) NOT NULL,
  event_hash CHAR(64) NOT NULL UNIQUE
);

CREATE INDEX IF NOT EXISTS idx_audit_events_document_seq ON audit_events (document_id, seq DESC);
CREATE INDEX IF NOT EXISTS idx_audit_events_actor_seq ON audit_events (actor_id, seq DESC);
CREATE INDEX IF NOT EXISTS idx_audit_events_action_seq ON audit_events (action, seq DESC);
CREATE INDEX IF NOT EXISTS idx_audit_events_created_at ON audit_events (created_at DESC);

CREATE OR REPLACE FUNCTION prevent_audit_events_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'audit_events is append-only: % operations are prohibited', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_events_no_update_delete ON audit_events;
CREATE TRIGGER trg_audit_events_no_update_delete
  BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW
  EXECUTE FUNCTION prevent_audit_events_mutation();
