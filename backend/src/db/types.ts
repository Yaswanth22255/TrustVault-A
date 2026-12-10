export type UserRole = 'USER' | 'ADMIN';
export type SharePermission = 'VIEW' | 'DOWNLOAD';
export type PermissionStatus = 'ACTIVE' | 'REVOKED';
export type AuditAction =
  | 'LOGIN'
  | 'UPLOAD'
  | 'SHARE'
  | 'REVOKE'
  | 'VIEW'
  | 'DOWNLOAD'
  | 'DELETE'
  | 'ADMIN_INSPECT';

export interface DbQueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number;
}

export interface DbClient {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<DbQueryResult<T>>;
  exec(sql: string): Promise<void>;
}

export interface Database extends DbClient {
  withTransaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export interface UserRow {
  id: string;
  email: string;
  display_name: string;
  password_hash: string;
  role: UserRole;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface SessionRow {
  id: string;
  token_hash: string;
  user_id: string;
  csrf_secret: string;
  expires_at: Date | string;
  revoked_at: Date | string | null;
  ip_address: string | null;
  user_agent: string | null;
  created_at: Date | string;
}

export interface DocumentRow {
  id: string;
  owner_id: string;
  original_filename: string;
  mime_type: string;
  size_bytes: string | number;
  sha256_checksum: string;
  storage_key: string;
  deleted_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface DocumentPermissionRow {
  id: string;
  document_id: string;
  recipient_id: string;
  granted_by: string;
  permission: SharePermission;
  status: PermissionStatus;
  created_at: Date | string;
  updated_at: Date | string;
  revoked_at: Date | string | null;
  revoked_by: string | null;
}

export interface AuditEventRow {
  seq: string | number;
  id: string;
  actor_id: string | null;
  action: AuditAction;
  document_id: string | null;
  target_user_id: string | null;
  created_at: Date | string;
  metadata_json: string;
  previous_hash: string;
  event_hash: string;
}
