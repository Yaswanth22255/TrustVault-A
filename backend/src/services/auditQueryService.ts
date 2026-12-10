import type { AuditAction, Database } from '../db/types.js';
import type { PublicUser } from './authService.js';

export interface AuditEventDto {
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

export interface AuditFilterParams {
  action?: AuditAction;
  documentId?: string;
  userId?: string;
  fromDate?: string;
  toDate?: string;
  limit?: number;
}

export interface DashboardSummaryDto {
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
  recentSecurityEvents: AuditEventDto[];
}

export class AuditQueryService {
  constructor(private readonly db: Database) {}

  async listAuditEvents(user: PublicUser, filters: AuditFilterParams): Promise<AuditEventDto[]> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    const addParam = (val: unknown): string => {
      params.push(val);
      return `$${params.length}`;
    };

    // Regular users only inspect audit events for documents they own or actions involving them.
    // Admins can inspect the full system audit trail.
    if (user.role !== 'ADMIN') {
      const uid = addParam(user.id);
      conditions.push(`(ae.actor_id = ${uid} OR ae.target_user_id = ${uid} OR d.owner_id = ${uid})`);
    }

    if (filters.action) {
      conditions.push(`ae.action = ${addParam(filters.action)}`);
    }
    if (filters.documentId) {
      conditions.push(`ae.document_id = ${addParam(filters.documentId)}`);
    }
    if (filters.userId) {
      const uidFilter = addParam(filters.userId);
      conditions.push(`(ae.actor_id = ${uidFilter} OR ae.target_user_id = ${uidFilter})`);
    }
    if (filters.fromDate) {
      conditions.push(`ae.created_at >= ${addParam(filters.fromDate)}`);
    }
    if (filters.toDate) {
      conditions.push(`ae.created_at <= ${addParam(filters.toDate)}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const limitVal = Math.min(Math.max(filters.limit ?? 100, 1), 250);
    const limitParam = addParam(limitVal);

    const res = await this.db.query<{
      seq: string | number;
      id: string;
      action: AuditAction;
      actor_id: string | null;
      actor_email: string | null;
      actor_name: string | null;
      document_id: string | null;
      document_filename: string | null;
      target_user_id: string | null;
      target_email: string | null;
      target_name: string | null;
      created_at: Date | string;
      metadata_json: string;
      previous_hash: string;
      event_hash: string;
    }>(
      `SELECT ae.*,
              actor.email AS actor_email,
              actor.display_name AS actor_name,
              d.original_filename AS document_filename,
              target.email AS target_email,
              target.display_name AS target_name
       FROM audit_events ae
       LEFT JOIN users actor ON actor.id = ae.actor_id
       LEFT JOIN documents d ON d.id = ae.document_id
       LEFT JOIN users target ON target.id = ae.target_user_id
       ${whereClause}
       ORDER BY ae.seq DESC
       LIMIT ${limitParam}`,
      params,
    );

    return res.rows.map((r) => {
      let metadata: Record<string, unknown> = {};
      try {
        metadata = JSON.parse(r.metadata_json) as Record<string, unknown>;
      } catch {
        metadata = {};
      }
      return {
        seq: Number(r.seq),
        id: r.id,
        action: r.action,
        actorId: r.actor_id,
        actorEmail: r.actor_email,
        actorName: r.actor_name,
        documentId: r.document_id,
        documentFilename: r.document_filename,
        targetUserId: r.target_user_id,
        targetEmail: r.target_email,
        targetName: r.target_name,
        createdAt: new Date(r.created_at).toISOString(),
        metadata,
        previousHash: r.previous_hash,
        eventHash: r.event_hash,
      };
    });
  }

  async getDashboardSummary(user: PublicUser): Promise<DashboardSummaryDto> {
    const [ownedRes, sharedWithRes, sharedByRes, recentDocsRes, recentEvents] = await Promise.all([
      this.db.query<{ cnt: string | number }>(
        'SELECT COUNT(*) AS cnt FROM documents WHERE owner_id = $1 AND deleted_at IS NULL',
        [user.id],
      ),
      this.db.query<{ cnt: string | number }>(
        `SELECT COUNT(*) AS cnt
         FROM document_permissions dp
         JOIN documents d ON d.id = dp.document_id
         WHERE dp.recipient_id = $1 AND dp.status = 'ACTIVE' AND d.deleted_at IS NULL`,
        [user.id],
      ),
      this.db.query<{ cnt: string | number }>(
        `SELECT COUNT(DISTINCT d.id) AS cnt
         FROM documents d
         JOIN document_permissions dp ON dp.document_id = d.id AND dp.status = 'ACTIVE'
         WHERE d.owner_id = $1 AND d.deleted_at IS NULL`,
        [user.id],
      ),
      this.db.query<{
        id: string;
        original_filename: string;
        mime_type: string;
        size_bytes: string | number;
        created_at: Date | string;
        relationship: 'OWNER' | 'SHARED_WITH_ME';
      }>(
        `SELECT id, original_filename, mime_type, size_bytes, created_at, relationship
         FROM (
           SELECT d.id, d.original_filename, d.mime_type, d.size_bytes, d.created_at, 'OWNER' AS relationship
           FROM documents d
           WHERE d.owner_id = $1 AND d.deleted_at IS NULL
           UNION ALL
           SELECT d.id, d.original_filename, d.mime_type, d.size_bytes, dp.updated_at AS created_at, 'SHARED_WITH_ME' AS relationship
           FROM document_permissions dp
           JOIN documents d ON d.id = dp.document_id
           WHERE dp.recipient_id = $1 AND dp.status = 'ACTIVE' AND d.deleted_at IS NULL
         ) combined
         ORDER BY created_at DESC
         LIMIT 6`,
        [user.id],
      ),
      this.listAuditEvents(user, { limit: 8 }),
    ]);

    return {
      ownedCount: Number(ownedRes.rows[0]?.cnt ?? 0),
      sharedWithMeCount: Number(sharedWithRes.rows[0]?.cnt ?? 0),
      sharedByMeCount: Number(sharedByRes.rows[0]?.cnt ?? 0),
      recentDocuments: recentDocsRes.rows.map((r) => ({
        id: r.id,
        originalFilename: r.original_filename,
        mimeType: r.mime_type,
        sizeBytes: Number(r.size_bytes),
        createdAt: new Date(r.created_at).toISOString(),
        relationship: r.relationship,
      })),
      recentSecurityEvents: recentEvents,
    };
  }
}
