import crypto from 'node:crypto';
import type { Database, DocumentRow, SharePermission } from '../db/types.js';
import type { StorageProvider } from '../storage/storageProvider.js';
import { sha256Hex } from '../utils/crypto.js';
import { AppError, ForbiddenError } from '../utils/errors.js';
import { validateUploadedFile } from '../utils/fileValidation.js';
import { AuditService } from './auditService.js';
import type { PublicUser } from './authService.js';
import { AuthorizationService } from './authorizationService.js';

export interface DocumentSummaryDto {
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

export interface DocumentContentResult {
  document: DocumentSummaryDto;
  buffer: Buffer;
}

interface DocumentAuthCapabilities {
  effectiveRole: 'OWNER' | 'ADMIN' | SharePermission;
  canView?: boolean;
  canDownload?: boolean;
  canManage?: boolean;
}

function toDocumentDto(
  row: DocumentRow & {
    owner_email: string;
    owner_name: string;
    active_share_count?: string | number;
  },
  auth: 'OWNER' | SharePermission | DocumentAuthCapabilities,
): DocumentSummaryDto {
  const effectiveRole = typeof auth === 'string' ? auth : auth.effectiveRole;
  const canManage =
    typeof auth === 'string'
      ? effectiveRole === 'OWNER'
      : auth.canManage ?? (effectiveRole === 'OWNER' || effectiveRole === 'ADMIN');
  const canDownload =
    typeof auth === 'string'
      ? effectiveRole === 'OWNER' || effectiveRole === 'DOWNLOAD'
      : auth.canDownload ?? (effectiveRole === 'OWNER' || effectiveRole === 'DOWNLOAD');
  const canView =
    typeof auth === 'string'
      ? true
      : auth.canView ?? effectiveRole !== 'ADMIN';

  return {
    id: row.id,
    originalFilename: row.original_filename,
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes),
    sha256Checksum: row.sha256_checksum,
    ownerId: row.owner_id,
    ownerEmail: row.owner_email,
    ownerName: row.owner_name,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
    effectiveRole,
    canView,
    canDownload,
    canManage,
    activeShareCount: Number(row.active_share_count ?? 0),
  };
}

export class DocumentService {
  constructor(
    private readonly db: Database,
    private readonly storage: StorageProvider,
    private readonly authz: AuthorizationService,
    private readonly audit: AuditService,
    private readonly maxUploadBytes: number,
  ) {}

  async uploadDocument(
    user: PublicUser,
    file: { originalname: string; mimetype: string; buffer: Buffer },
  ): Promise<DocumentSummaryDto> {
    const validated = validateUploadedFile({
      originalName: file.originalname,
      declaredMimeType: file.mimetype,
      buffer: file.buffer,
      maxBytes: this.maxUploadBytes,
    });

    const documentId = crypto.randomUUID();
    const storageKey = `${user.id}/${documentId}/${crypto.randomUUID()}.bin`;
    const checksum = sha256Hex(file.buffer);
    const sizeBytes = file.buffer.length;

    await this.storage.putObject(storageKey, file.buffer, validated.mimeType);

    try {
      const inserted = await this.db.withTransaction(async (tx) => {
        const docRes = await tx.query<DocumentRow>(
          `INSERT INTO documents (
             id, owner_id, original_filename, mime_type, size_bytes, sha256_checksum, storage_key
           ) VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING *`,
          [
            documentId,
            user.id,
            validated.sanitizedFilename,
            validated.mimeType,
            sizeBytes,
            checksum,
            storageKey,
          ],
        );

        await this.audit.recordEventInTx(tx, {
          actorId: user.id,
          action: 'UPLOAD',
          documentId,
          metadata: {
            filename: validated.sanitizedFilename,
            mimeType: validated.mimeType,
            sizeBytes,
            sha256Checksum: checksum,
          },
        });

        return docRes.rows[0];
      });

      return toDocumentDto(
        {
          ...inserted,
          owner_email: user.email,
          owner_name: user.displayName,
          active_share_count: 0,
        },
        'OWNER',
      );
    } catch (err) {
      // Clean up orphaned file bytes if DB transaction failed
      await this.storage.deleteObject(storageKey).catch(() => undefined);
      throw err;
    }
  }

  async listMyDocuments(user: PublicUser, search?: string): Promise<DocumentSummaryDto[]> {
    const term = search?.trim() ? `%${search.trim().toLowerCase()}%` : null;
    const res = await this.db.query<
      DocumentRow & {
        owner_email: string;
        owner_name: string;
        active_share_count: string | number;
      }
    >(
      `SELECT d.*,
              u.email AS owner_email,
              u.display_name AS owner_name,
              COUNT(dp.id) FILTER (WHERE dp.status = 'ACTIVE') AS active_share_count
       FROM documents d
       JOIN users u ON u.id = d.owner_id
       LEFT JOIN document_permissions dp ON dp.document_id = d.id
       WHERE d.owner_id = $1
         AND d.deleted_at IS NULL
         AND ($2::text IS NULL OR LOWER(d.original_filename) LIKE $2)
       GROUP BY d.id, u.email, u.display_name
       ORDER BY d.created_at DESC`,
      [user.id, term],
    );

    return res.rows.map((r) => toDocumentDto(r, 'OWNER'));
  }

  async listSharedWithMe(user: PublicUser, search?: string): Promise<DocumentSummaryDto[]> {
    const term = search?.trim() ? `%${search.trim().toLowerCase()}%` : null;
    const res = await this.db.query<
      DocumentRow & {
        owner_email: string;
        owner_name: string;
        granted_permission: SharePermission;
      }
    >(
      `SELECT d.*,
              u.email AS owner_email,
              u.display_name AS owner_name,
              dp.permission AS granted_permission
       FROM document_permissions dp
       JOIN documents d ON d.id = dp.document_id
       JOIN users u ON u.id = d.owner_id
       WHERE dp.recipient_id = $1
         AND dp.status = 'ACTIVE'
         AND d.deleted_at IS NULL
         AND ($2::text IS NULL OR LOWER(d.original_filename) LIKE $2 OR LOWER(u.email) LIKE $2)
       ORDER BY dp.updated_at DESC`,
      [user.id, term],
    );

    return res.rows.map((r) => toDocumentDto({ ...r, active_share_count: 0 }, r.granted_permission));
  }

  async listSharedByMe(user: PublicUser, search?: string): Promise<DocumentSummaryDto[]> {
    const term = search?.trim() ? `%${search.trim().toLowerCase()}%` : null;
    const res = await this.db.query<
      DocumentRow & {
        owner_email: string;
        owner_name: string;
        active_share_count: string | number;
      }
    >(
      `SELECT d.*,
              u.email AS owner_email,
              u.display_name AS owner_name,
              COUNT(dp.id) AS active_share_count
       FROM documents d
       JOIN users u ON u.id = d.owner_id
       JOIN document_permissions dp ON dp.document_id = d.id AND dp.status = 'ACTIVE'
       WHERE d.owner_id = $1
         AND d.deleted_at IS NULL
         AND ($2::text IS NULL OR LOWER(d.original_filename) LIKE $2)
       GROUP BY d.id, u.email, u.display_name
       ORDER BY d.updated_at DESC`,
      [user.id, term],
    );

    return res.rows.map((r) => toDocumentDto(r, 'OWNER'));
  }

  async getDocumentMetadata(user: PublicUser, documentId: string): Promise<DocumentSummaryDto> {
    const authzCtx = await this.authz.authorizeDocument(user, documentId, 'METADATA');

    let activeShareCount = 0;
    if (authzCtx.canManage) {
      const cntRes = await this.db.query<{ cnt: string | number }>(
        `SELECT COUNT(*) AS cnt FROM document_permissions WHERE document_id = $1 AND status = 'ACTIVE'`,
        [documentId],
      );
      activeShareCount = Number(cntRes.rows[0]?.cnt ?? 0);
    }

    return toDocumentDto(
      {
        ...authzCtx.document,
        active_share_count: activeShareCount,
      },
      {
        effectiveRole: authzCtx.effectiveRole,
        canView: authzCtx.canView,
        canDownload: authzCtx.canDownload,
        canManage: authzCtx.canManage,
      },
    );
  }

  async accessDocumentContent(
    user: PublicUser,
    documentId: string,
    mode: 'VIEW' | 'DOWNLOAD',
  ): Promise<DocumentContentResult> {
    const authzCtx = await this.authz.authorizeDocument(user, documentId, mode);
    const buffer = await this.storage.getObjectBuffer(authzCtx.document.storage_key);

    // Verify stored object SHA-256 integrity BEFORE auditing or serving bytes (F-07)
    const computedChecksum = sha256Hex(buffer);
    const expectedHex = Buffer.from(authzCtx.document.sha256_checksum, 'hex');
    const actualHex = Buffer.from(computedChecksum, 'hex');
    const checksumMatches =
      expectedHex.length === 32 &&
      actualHex.length === 32 &&
      crypto.timingSafeEqual(expectedHex, actualHex);

    if (!checksumMatches) {
      throw new AppError(
        500,
        'INTEGRITY_CHECK_FAILED',
        'Stored document failed SHA-256 integrity verification',
      );
    }

    // Re-verify live authorization inside the audit transaction to handle concurrent revocation races (G2)
    await this.db.withTransaction(async (tx) => {
      const docCheck = await tx.query<{ owner_id: string }>(
        'SELECT owner_id FROM documents WHERE id = $1 AND deleted_at IS NULL FOR SHARE',
        [documentId],
      );
      if (docCheck.rowCount === 0) {
        throw new ForbiddenError('You are not authorised to access this document');
      }

      if (docCheck.rows[0].owner_id !== user.id) {
        const permCheck = await tx.query<{ permission: SharePermission }>(
          `SELECT permission
           FROM document_permissions
           WHERE document_id = $1
             AND recipient_id = $2
             AND status = 'ACTIVE'
           FOR SHARE`,
          [documentId, user.id],
        );
        if (permCheck.rowCount === 0) {
          throw new ForbiddenError('Access to this document has been revoked');
        }
        if (mode === 'DOWNLOAD' && permCheck.rows[0].permission !== 'DOWNLOAD') {
          throw new ForbiddenError('Your permission level (VIEW) does not allow downloading this document');
        }
      }

      await this.audit.recordEventInTx(tx, {
        actorId: user.id,
        action: mode,
        documentId,
        metadata: {
          filename: authzCtx.document.original_filename,
          effectiveRole: authzCtx.effectiveRole,
        },
      });
    });

    return {
      document: toDocumentDto(authzCtx.document, {
        effectiveRole: authzCtx.effectiveRole,
        canView: authzCtx.canView,
        canDownload: authzCtx.canDownload,
        canManage: authzCtx.canManage,
      }),
      buffer,
    };
  }

  async deleteDocument(user: PublicUser, documentId: string): Promise<void> {
    const authzCtx = await this.authz.authorizeDocument(user, documentId, 'MANAGE');

    await this.db.withTransaction(async (tx) => {
      const updated = await tx.query<{ id: string }>(
        `UPDATE documents
         SET deleted_at = now(), updated_at = now()
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id`,
        [documentId],
      );

      if (updated.rowCount === 0) {
        throw new ForbiddenError('You are not authorised to delete this document');
      }

      await tx.query(
        `UPDATE document_permissions
         SET status = 'REVOKED',
             revoked_at = now(),
             revoked_by = $2,
             updated_at = now()
         WHERE document_id = $1 AND status = 'ACTIVE'`,
        [documentId, user.id],
      );

      await this.audit.recordEventInTx(tx, {
        actorId: user.id,
        action: 'DELETE',
        documentId,
        metadata: {
          filename: authzCtx.document.original_filename,
          actedAsAdmin: user.id !== authzCtx.document.owner_id,
          documentOwnerId: authzCtx.document.owner_id,
        },
      });
    });

    // Purge private storage bytes immediately after transaction commits
    await this.storage.deleteObject(authzCtx.document.storage_key);
  }
}
