import { Router } from 'express';
import { z } from 'zod';
import type { Database } from '../db/types.js';
import type { AuditQueryService } from '../services/auditQueryService.js';
import type { AuditService } from '../services/auditService.js';

const auditFilterSchema = z.object({
  action: z
    .enum(['LOGIN', 'UPLOAD', 'SHARE', 'REVOKE', 'VIEW', 'DOWNLOAD', 'DELETE', 'ADMIN_INSPECT'])
    .optional(),
  documentId: z.string().uuid().optional(),
  userId: z.string().uuid().optional(),
  fromDate: z.string().datetime().optional(),
  toDate: z.string().datetime().optional(),
  limit: z.coerce.number().int().min(1).max(250).optional(),
});

export function createAuditRouter(params: {
  db: Database;
  auditService: AuditService;
  auditQueryService: AuditQueryService;
  requireAuth: ReturnType<typeof import('../middleware/authMiddleware.js').createRequireAuth>;
}): Router {
  const router = Router();
  const { db, auditService, auditQueryService, requireAuth } = params;

  router.use(requireAuth);

  router.get('/events', async (req, res, next) => {
    try {
      const parsed = auditFilterSchema.parse({
        action: req.query.action || undefined,
        documentId: req.query.documentId || undefined,
        userId: req.query.userId || undefined,
        fromDate: req.query.fromDate || undefined,
        toDate: req.query.toDate || undefined,
        limit: req.query.limit || undefined,
      });
      const user = req.auth!.user;
      if (user.role === 'ADMIN') {
        await auditService.recordEvent(db, {
          actorId: user.id,
          action: 'ADMIN_INSPECT',
          documentId: parsed.documentId ?? null,
          targetUserId: parsed.userId ?? null,
          metadata: {
            scope: 'AUDIT_EVENTS',
            actionFilter: parsed.action ?? null,
            fromDate: parsed.fromDate ?? null,
            toDate: parsed.toDate ?? null,
          },
        });
      }
      const events = await auditQueryService.listAuditEvents(user, parsed);
      res.status(200).json({ events });
    } catch (err) {
      next(err);
    }
  });

  router.get('/verify', async (_req, res, next) => {
    try {
      const verification = await auditService.verifyChain(db);
      res.status(200).json({ verification });
    } catch (err) {
      next(err);
    }
  });

  // Intentionally no POST, PUT, PATCH, or DELETE routes on /api/audit (G5 append-only)
  return router;
}
