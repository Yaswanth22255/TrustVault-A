import { Router } from 'express';
import type { Database } from '../db/types.js';
import { requireAdmin } from '../middleware/authMiddleware.js';
import type { AuditQueryService } from '../services/auditQueryService.js';
import type { AuditService } from '../services/auditService.js';
import type { SharingService } from '../services/sharingService.js';

export function createSystemRouter(params: {
  db: Database;
  sharingService: SharingService;
  auditQueryService: AuditQueryService;
  auditService: AuditService;
  requireAuth: ReturnType<typeof import('../middleware/authMiddleware.js').createRequireAuth>;
}): {
  userRouter: Router;
  dashboardRouter: Router;
  adminRouter: Router;
} {
  const { db, sharingService, auditQueryService, auditService, requireAuth } = params;

  const userRouter = Router();
  userRouter.use(requireAuth);
  userRouter.get('/search', async (req, res, next) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      const users = await sharingService.searchUsers(req.auth!.user, q);
      res.status(200).json({ users });
    } catch (err) {
      next(err);
    }
  });

  const dashboardRouter = Router();
  dashboardRouter.use(requireAuth);
  dashboardRouter.get('/', async (req, res, next) => {
    try {
      const summary = await auditQueryService.getDashboardSummary(req.auth!.user);
      res.status(200).json({ summary });
    } catch (err) {
      next(err);
    }
  });

  const adminRouter = Router();
  adminRouter.use(requireAuth, requireAdmin);
  adminRouter.get('/overview', async (req, res, next) => {
    try {
      await auditService.recordEvent(db, {
        actorId: req.auth!.user.id,
        action: 'ADMIN_INSPECT',
        metadata: {
          scope: 'ADMIN_OVERVIEW',
        },
      });

      const [usersCnt, docsCnt, activeSharesCnt, auditCnt, usersList, documentsList, verification] =
        await Promise.all([
          db.query<{ cnt: string | number }>('SELECT COUNT(*) AS cnt FROM users'),
          db.query<{ cnt: string | number }>(
            'SELECT COUNT(*) AS cnt FROM documents WHERE deleted_at IS NULL',
          ),
          db.query<{ cnt: string | number }>(
            "SELECT COUNT(*) AS cnt FROM document_permissions WHERE status = 'ACTIVE'",
          ),
          db.query<{ cnt: string | number }>('SELECT COUNT(*) AS cnt FROM audit_events'),
          db.query<{
            id: string;
            email: string;
            display_name: string;
            role: string;
            created_at: Date | string;
          }>('SELECT id, email, display_name, role, created_at FROM users ORDER BY created_at DESC LIMIT 100'),
          db.query<{
            id: string;
            original_filename: string;
            mime_type: string;
            size_bytes: string | number;
            owner_id: string;
            owner_email: string;
            owner_name: string;
            active_share_count: string | number;
            created_at: Date | string;
          }>(
            `SELECT d.id,
                    d.original_filename,
                    d.mime_type,
                    d.size_bytes,
                    d.owner_id,
                    u.email AS owner_email,
                    u.display_name AS owner_name,
                    d.created_at,
                    COUNT(dp.id) FILTER (WHERE dp.status = 'ACTIVE') AS active_share_count
             FROM documents d
             INNER JOIN users u ON u.id = d.owner_id
             LEFT JOIN document_permissions dp ON dp.document_id = d.id
             WHERE d.deleted_at IS NULL
             GROUP BY d.id, u.email, u.display_name
             ORDER BY d.created_at DESC
             LIMIT 100`,
          ),
          auditService.verifyChain(db),
        ]);

      res.status(200).json({
        overview: {
          totalUsers: Number(usersCnt.rows[0]?.cnt ?? 0),
          activeDocuments: Number(docsCnt.rows[0]?.cnt ?? 0),
          activeShares: Number(activeSharesCnt.rows[0]?.cnt ?? 0),
          totalAuditEvents: Number(auditCnt.rows[0]?.cnt ?? 0),
          chainVerification: verification,
          users: usersList.rows.map((u) => ({
            id: u.id,
            email: u.email,
            displayName: u.display_name,
            role: u.role,
            createdAt: new Date(u.created_at).toISOString(),
          })),
          documents: documentsList.rows.map((d) => ({
            id: d.id,
            originalFilename: d.original_filename,
            mimeType: d.mime_type,
            sizeBytes: Number(d.size_bytes),
            ownerId: d.owner_id,
            ownerEmail: d.owner_email,
            ownerName: d.owner_name,
            activeShareCount: Number(d.active_share_count ?? 0),
            createdAt: new Date(d.created_at).toISOString(),
          })),
        },
      });
    } catch (err) {
      next(err);
    }
  });

  return { userRouter, dashboardRouter, adminRouter };
}
