import { z } from 'zod';
import type { Database, DocumentRow, SharePermission } from '../db/types.js';
import { ForbiddenError } from '../utils/errors.js';
import type { PublicUser } from './authService.js';

export type DocumentCapability = 'VIEW' | 'DOWNLOAD' | 'MANAGE';

export interface DocumentAuthorizationContext {
  document: DocumentRow & { owner_email: string; owner_name: string };
  effectiveRole: 'OWNER' | SharePermission;
  canView: boolean;
  canDownload: boolean;
  canManage: boolean;
}

const uuidSchema = z.string().uuid();

export class AuthorizationService {
  constructor(private readonly db: Database) {}

  /**
   * Centralised live server-side authorisation check (G1, G2, G3, G4).
   * Always queries the current database state (never cached, never relies on URL/token claims).
   * Uses uniform non-disclosing 403 Forbidden for unauthorized or nonexistent documents.
   */
  async authorizeDocument(
    user: PublicUser,
    documentId: string,
    requiredCapability: DocumentCapability,
  ): Promise<DocumentAuthorizationContext> {
    if (!uuidSchema.safeParse(documentId).success) {
      throw new ForbiddenError('You are not authorised to access this document');
    }

    const docRes = await this.db.query<DocumentRow & { owner_email: string; owner_name: string }>(
      `SELECT d.*, u.email AS owner_email, u.display_name AS owner_name
       FROM documents d
       JOIN users u ON u.id = d.owner_id
       WHERE d.id = $1 AND d.deleted_at IS NULL`,
      [documentId],
    );

    if (docRes.rowCount === 0) {
      throw new ForbiddenError('You are not authorised to access this document');
    }

    const document = docRes.rows[0];

    if (document.owner_id === user.id) {
      return {
        document,
        effectiveRole: 'OWNER',
        canView: true,
        canDownload: true,
        canManage: true,
      };
    }

    // Active share permission check at exact request time (G2: immediate revocation)
    const permRes = await this.db.query<{ permission: SharePermission }>(
      `SELECT permission
       FROM document_permissions
       WHERE document_id = $1
         AND recipient_id = $2
         AND status = 'ACTIVE'`,
      [documentId, user.id],
    );

    if (permRes.rowCount === 0) {
      throw new ForbiddenError('You are not authorised to access this document');
    }

    const permission = permRes.rows[0].permission;
    const canView = true;
    const canDownload = permission === 'DOWNLOAD';
    const canManage = false;

    if (requiredCapability === 'MANAGE') {
      throw new ForbiddenError('Only the document owner can manage sharing or delete this document');
    }

    if (requiredCapability === 'DOWNLOAD' && !canDownload) {
      throw new ForbiddenError('Your permission level (VIEW) does not allow downloading this document');
    }

    return {
      document,
      effectiveRole: permission,
      canView,
      canDownload,
      canManage,
    };
  }
}
