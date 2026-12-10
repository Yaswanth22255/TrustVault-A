export type UserRole = 'USER' | 'ADMIN';
export type SharePermission = 'VIEW' | 'DOWNLOAD';
export type AuditAction =
  | 'LOGIN'
  | 'UPLOAD'
  | 'SHARE'
  | 'REVOKE'
  | 'VIEW'
  | 'DOWNLOAD'
  | 'DELETE'
  | 'ADMIN_INSPECT';

export interface User {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  createdAt: string;
}

export interface DocumentItem {
  id: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  sha256Checksum: string;
  ownerId: string;
  ownerEmail: string;
  ownerName: string;
  createdAt: string;
  updatedAt: string;
  effectiveRole: 'OWNER' | 'ADMIN' | SharePermission;
  canView: boolean;
  canDownload: boolean;
  canManage: boolean;
  activeShareCount: number;
}

export interface PermissionEntry {
  id: string;
  documentId: string;
  recipientId: string;
  recipientEmail: string;
  recipientName: string;
  permission: SharePermission;
  status: 'ACTIVE' | 'REVOKED';
  createdAt: string;
  updatedAt: string;
  revokedAt: string | null;
}

export interface RecipientSearchResult {
  id: string;
  email: string;
  displayName: string;
}

export interface AuditEventItem {
  seq: number;
  id: string;
  action: AuditAction;
  actorId: string | null;
  actorEmail: string | null;
  actorName: string | null;
  documentId: string | null;
  documentFilename: string | null;
  targetUserId: string | null;
  targetEmail: string | null;
  targetName: string | null;
  createdAt: string;
  metadata: Record<string, unknown>;
  previousHash: string;
  eventHash: string;
}

export interface AuditChainVerification {
  valid: boolean;
  totalEvents: number;
  checkedEvents: number;
  headHash: string;
  firstInvalidSeq: number | null;
  reason: string | null;
}

export interface DashboardSummary {
  ownedCount: number;
  sharedWithMeCount: number;
  sharedByMeCount: number;
  recentDocuments: Array<{
    id: string;
    originalFilename: string;
    mimeType: string;
    sizeBytes: number;
    createdAt: string;
    relationship: 'OWNER' | 'SHARED_WITH_ME';
  }>;
  recentSecurityEvents: AuditEventItem[];
}

export interface AdminManagedDocument {
  id: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  ownerId: string;
  ownerEmail: string;
  ownerName: string;
  activeShareCount: number;
  createdAt: string;
}

export interface AdminOverview {
  totalUsers: number;
  activeDocuments: number;
  activeShares: number;
  totalAuditEvents: number;
  chainVerification: AuditChainVerification;
  users: User[];
  documents: AdminManagedDocument[];
}
