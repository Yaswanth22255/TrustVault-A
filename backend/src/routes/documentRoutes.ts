import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import type { DocumentService } from '../services/documentService.js';
import type { SharingService } from '../services/sharingService.js';
import { BadRequestError } from '../utils/errors.js';

const sharePayloadSchema = z.object({
  recipientId: z.string().uuid(),
  permission: z.enum(['VIEW', 'DOWNLOAD']),
});

function safeContentDispositionFilename(filename: string): string {
  const cleaned = filename.replace(/["\\\r\n]/g, '_');
  return `"${cleaned}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

function paramStr(val: string | string[] | undefined): string {
  return Array.isArray(val) ? (val[0] ?? '') : (val ?? '');
}

export function createDocumentRouter(params: {
  cfg: AppConfig;
  documentService: DocumentService;
  sharingService: SharingService;
  requireAuth: ReturnType<typeof import('../middleware/authMiddleware.js').createRequireAuth>;
  requireCsrf: typeof import('../middleware/csrfMiddleware.js').requireCsrf;
}): Router {
  const router = Router();
  const { cfg, documentService, sharingService, requireAuth, requireCsrf } = params;

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: cfg.maxUploadBytes,
      files: 1,
    },
  });

  router.use(requireAuth);

  router.post('/', requireCsrf, upload.single('file'), async (req, res, next) => {
    try {
      if (!req.file) {
        throw new BadRequestError('A file is required under field "file"', 'MISSING_FILE');
      }
      // Owner identity is strictly taken from authenticated server session (req.auth.user)
      const document = await documentService.uploadDocument(req.auth!.user, {
        originalname: req.file.originalname,
        mimetype: req.file.mimetype,
        buffer: req.file.buffer,
      });
      res.status(201).json({ document });
    } catch (err) {
      next(err);
    }
  });

  router.get('/mine', async (req, res, next) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : undefined;
      const documents = await documentService.listMyDocuments(req.auth!.user, q);
      res.status(200).json({ documents });
    } catch (err) {
      next(err);
    }
  });

  router.get('/shared-with-me', async (req, res, next) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : undefined;
      const documents = await documentService.listSharedWithMe(req.auth!.user, q);
      res.status(200).json({ documents });
    } catch (err) {
      next(err);
    }
  });

  router.get('/shared-by-me', async (req, res, next) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : undefined;
      const documents = await documentService.listSharedByMe(req.auth!.user, q);
      res.status(200).json({ documents });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const document = await documentService.getDocumentMetadata(req.auth!.user, paramStr(req.params.id));
      res.status(200).json({ document });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/view', async (req, res, next) => {
    try {
      const { document, buffer } = await documentService.accessDocumentContent(
        req.auth!.user,
        paramStr(req.params.id),
        'VIEW',
      );
      res.setHeader('Content-Type', document.mimeType);
      res.setHeader(
        'Content-Disposition',
        `inline; filename=${safeContentDispositionFilename(document.originalFilename)}`,
      );
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'none'; object-src 'self'; img-src 'self'; style-src 'unsafe-inline'; script-src 'none'; frame-ancestors 'self'",
      );
      res.status(200).send(buffer);
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/download', async (req, res, next) => {
    try {
      const { document, buffer } = await documentService.accessDocumentContent(
        req.auth!.user,
        paramStr(req.params.id),
        'DOWNLOAD',
      );
      res.setHeader('Content-Type', document.mimeType);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename=${safeContentDispositionFilename(document.originalFilename)}`,
      );
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.status(200).send(buffer);
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id', requireCsrf, async (req, res, next) => {
    try {
      await documentService.deleteDocument(req.auth!.user, paramStr(req.params.id));
      res.status(200).json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/permissions', async (req, res, next) => {
    try {
      const permissions = await sharingService.listPermissions(req.auth!.user, paramStr(req.params.id));
      res.status(200).json({ permissions });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/permissions', requireCsrf, async (req, res, next) => {
    try {
      const parsed = sharePayloadSchema.parse(req.body);
      const permission = await sharingService.grantOrUpdatePermission(
        req.auth!.user,
        paramStr(req.params.id),
        {
          recipientId: parsed.recipientId,
          permission: parsed.permission,
        },
      );
      res.status(201).json({ permission });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id/permissions/:recipientId', requireCsrf, async (req, res, next) => {
    try {
      const recipientId = z.string().uuid().parse(paramStr(req.params.recipientId));
      await sharingService.revokePermission(req.auth!.user, paramStr(req.params.id), recipientId);
      res.status(200).json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
