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
  adminRouter.get('/overview', async (_req, res, next) => {
    try {
      const [usersCnt, docsCnt, activeSharesCnt, auditCnt, usersList, verification] =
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
        },
      });
    } catch (err) {
      next(err);
    }
  });

  return { userRouter, dashboardRouter, adminRouter };
}
