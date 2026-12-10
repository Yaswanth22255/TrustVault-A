import crypto from 'node:crypto';
import type { Database, DocumentPermissionRow, SharePermission } from '../db/types.js';
import { BadRequestError, ConflictError, NotFoundError } from '../utils/errors.js';
import { AuditService } from './auditService.js';
import type { PublicUser } from './authService.js';
import { AuthorizationService } from './authorizationService.js';

export interface PermissionEntryDto {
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

export class SharingService {
  constructor(
    private readonly db: Database,
    private readonly authz: AuthorizationService,
    private readonly audit: AuditService,
  ) {}

  async searchUsers(currentUser: PublicUser, query: string): Promise<RecipientSearchResult[]> {
    const trimmed = query.trim().toLowerCase();
    if (trimmed.length < 2) {
      return [];
    }

    const res = await this.db.query<{ id: string; email: string; display_name: string }>(
      `SELECT id, email, display_name
       FROM users
       WHERE id <> $1
         AND (LOWER(email) LIKE $2 OR LOWER(display_name) LIKE $2)
       ORDER BY email ASC
       LIMIT 10`,
      [currentUser.id, `%${trimmed}%`],
    );

    return res.rows.map((r) => ({
      id: r.id,
      email: r.email,
      displayName: r.display_name,
    }));
  }

  async listPermissions(user: PublicUser, documentId: string): Promise<PermissionEntryDto[]> {
    await this.authz.authorizeDocument(user, documentId, 'MANAGE');

    const res = await this.db.query<
      DocumentPermissionRow & {
        recipient_email: string;
        recipient_name: string;
      }
    >(
      `SELECT dp.*, u.email AS recipient_email, u.display_name AS recipient_name
       FROM document_permissions dp
       JOIN users u ON u.id = dp.recipient_id
       WHERE dp.document_id = $1
       ORDER BY (dp.status = 'ACTIVE') DESC, dp.updated_at DESC`,
      [documentId],
    );

    return res.rows.map((r) => ({
      id: r.id,
      documentId: r.document_id,
      recipientId: r.recipient_id,
      recipientEmail: r.recipient_email,
      recipientName: r.recipient_name,
      permission: r.permission,
      status: r.status,
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
      revokedAt: r.revoked_at ? new Date(r.revoked_at).toISOString() : null,
    }));
  }

  async grantOrUpdatePermission(
    user: PublicUser,
    documentId: string,
    input: { recipientId: string; permission: SharePermission },
  ): Promise<PermissionEntryDto> {
    const authzCtx = await this.authz.authorizeDocument(user, documentId, 'MANAGE');

    if (input.recipientId === user.id || input.recipientId === authzCtx.document.owner_id) {
      throw new BadRequestError('Cannot share a document with its owner', 'SELF_SHARE_FORBIDDEN');
    }

    const recipientRes = await this.db.query<{
      id: string;
      email: string;
      display_name: string;
    }>('SELECT id, email, display_name FROM users WHERE id = $1', [input.recipientId]);

    if (recipientRes.rowCount === 0) {
      throw new NotFoundError('Recipient user not found', 'RECIPIENT_NOT_FOUND');
    }
    const recipient = recipientRes.rows[0];

    const row = await this.db.withTransaction(async (tx) => {
      const existing = await tx.query<DocumentPermissionRow>(
        `SELECT *
         FROM document_permissions
         WHERE document_id = $1
           AND recipient_id = $2
           AND status = 'ACTIVE'
         FOR UPDATE`,
        [documentId, input.recipientId],
      );

      let savedRow: DocumentPermissionRow;

      if (existing.rowCount > 0) {
        const current = existing.rows[0];
        if (current.permission === input.permission) {
          throw new ConflictError(
            `Recipient already has active ${input.permission} access`,
            'DUPLICATE_PERMISSION',
          );
        }

        const updated = await tx.query<DocumentPermissionRow>(
          `UPDATE document_permissions
           SET permission = $1, updated_at = now()
           WHERE id = $2
           RETURNING *`,
          [input.permission, current.id],
        );
        savedRow = updated.rows[0];

        await this.audit.recordEventInTx(tx, {
          actorId: user.id,
          action: 'SHARE',
          documentId,
          targetUserId: recipient.id,
          metadata: {
            permission: input.permission,
            newPermission: input.permission,
            previousPermission: current.permission,
            mode: 'UPDATED',
            actedAsAdmin: user.id !== authzCtx.document.owner_id,
            documentOwnerId: authzCtx.document.owner_id,
          },
        });
      } else {
        const permId = crypto.randomUUID();
        const inserted = await tx.query<DocumentPermissionRow>(
          `INSERT INTO document_permissions (
             id, document_id, recipient_id, granted_by, permission, status
           ) VALUES ($1, $2, $3, $4, $5, 'ACTIVE')
           RETURNING *`,
          [permId, documentId, recipient.id, user.id, input.permission],
        );
        savedRow = inserted.rows[0];

        await this.audit.recordEventInTx(tx, {
          actorId: user.id,
          action: 'SHARE',
          documentId,
          targetUserId: recipient.id,
          metadata: {
            permission: input.permission,
            newPermission: input.permission,
            previousPermission: null,
            mode: 'GRANTED',
            actedAsAdmin: user.id !== authzCtx.document.owner_id,
            documentOwnerId: authzCtx.document.owner_id,
          },
        });
      }

      return savedRow;
    });

    return {
      id: row.id,
      documentId: row.document_id,
      recipientId: row.recipient_id,
      recipientEmail: recipient.email,
      recipientName: recipient.display_name,
      permission: row.permission,
      status: row.status,
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
      revokedAt: null,
    };
  }

  async revokePermission(
    user: PublicUser,
    documentId: string,
    recipientId: string,
  ): Promise<void> {
    const authzCtx = await this.authz.authorizeDocument(user, documentId, 'MANAGE');

    await this.db.withTransaction(async (tx) => {
      const revoked = await tx.query<DocumentPermissionRow>(
        `UPDATE document_permissions
         SET status = 'REVOKED',
             revoked_at = now(),
             revoked_by = $3,
             updated_at = now()
         WHERE document_id = $1
           AND recipient_id = $2
           AND status = 'ACTIVE'
         RETURNING *`,
        [documentId, recipientId, user.id],
      );

      if (revoked.rowCount === 0) {
        throw new NotFoundError('No active sharing permission found for this user', 'SHARE_NOT_FOUND');
      }

      await this.audit.recordEventInTx(tx, {
        actorId: user.id,
        action: 'REVOKE',
        documentId,
        targetUserId: recipientId,
        metadata: {
          previousPermission: revoked.rows[0].permission,
          newPermission: null,
          actedAsAdmin: user.id !== authzCtx.document.owner_id,
          documentOwnerId: authzCtx.document.owner_id,
        },
      });
    });
  }
}
