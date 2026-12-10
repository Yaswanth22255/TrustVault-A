import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import type { AppConfig } from './config.js';
import type { Database } from './db/types.js';
import { createRequireAuth } from './middleware/authMiddleware.js';
import { createOriginGuard, requireCsrf } from './middleware/csrfMiddleware.js';
import { errorMiddleware } from './middleware/errorMiddleware.js';
import { createRateLimiter } from './middleware/rateLimitMiddleware.js';
import { createAuditRouter } from './routes/auditRoutes.js';
import { createAuthRouter } from './routes/authRoutes.js';
import { createDocumentRouter } from './routes/documentRoutes.js';
import { createSystemRouter } from './routes/systemRoutes.js';
import { AuditQueryService } from './services/auditQueryService.js';
import { AuditService } from './services/auditService.js';
import { AuthService } from './services/authService.js';
import { AuthorizationService } from './services/authorizationService.js';
import { DocumentService } from './services/documentService.js';
import { SharingService } from './services/sharingService.js';
import type { StorageProvider } from './storage/storageProvider.js';
import { ForbiddenError } from './utils/errors.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface AppDependencies {
  config: AppConfig;
  db: Database;
  storage: StorageProvider;
}

export function createApp(deps: AppDependencies): Express {
  const { config: cfg, db, storage } = deps;
  const app = express();

  app.set('trust proxy', cfg.trustProxy);

  app.use(
    helmet({
      frameguard: { action: 'sameorigin' },
      contentSecurityPolicy: false,
    }),
  );

  const allowedOrigins = new Set([...cfg.corsAllowedOrigins, cfg.appOrigin].filter(Boolean));
  app.use(
    cors({
      origin(origin, callback) {
        // Allow requests with no Origin header (curl, Supertest, same-origin server calls)
        if (!origin || allowedOrigins.has(origin)) {
          callback(null, true);
          return;
        }
        callback(new ForbiddenError('Origin not allowed by CORS', 'CORS_DENIED'));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'X-CSRF-Token'],
    }),
  );

  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));
  app.use(createOriginGuard(cfg));

  // Core services
  const auditService = new AuditService();
  const authService = new AuthService(db, auditService, cfg.sessionTtlMs);
  const authzService = new AuthorizationService(db);
  const documentService = new DocumentService(
    db,
    storage,
    authzService,
    auditService,
    cfg.maxUploadBytes,
  );
  const sharingService = new SharingService(db, authzService, auditService);
  const auditQueryService = new AuditQueryService(db);

  const requireAuth = createRequireAuth(authService, cfg);
  const authRateLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 30,
    keyPrefix: 'auth',
  });
  const loginAccountRateLimiter = createRateLimiter({
    windowMs: 15 * 60_000,
    maxRequests: 10,
    keyPrefix: 'login_account',
    keyGenerator: (req) => {
      const body = req.body as { email?: unknown } | undefined;
      if (!body || typeof body.email !== 'string') return null;
      const normalized = body.email.trim().toLowerCase();
      return normalized.length > 0 ? normalized : null;
    },
  });

  app.get('/api/health', async (_req, res, next) => {
    try {
      await db.query('SELECT 1');
      res.status(200).json({ status: 'ok', database: 'connected' });
    } catch (err) {
      next(err);
    }
  });

  app.use(
    '/api/auth',
    createAuthRouter({
      authService,
      cfg,
      requireAuth,
      requireCsrf,
      authRateLimiter,
      loginAccountRateLimiter,
    }),
  );

  app.use(
    '/api/documents',
    createDocumentRouter({
      cfg,
      documentService,
      sharingService,
      requireAuth,
      requireCsrf,
    }),
  );

  app.use(
    '/api/audit',
    createAuditRouter({
      db,
      auditService,
      auditQueryService,
      requireAuth,
    }),
  );

  const { userRouter, dashboardRouter, adminRouter } = createSystemRouter({
    db,
    sharingService,
    auditQueryService,
    auditService,
    requireAuth,
  });

  app.use('/api/users', userRouter);
  app.use('/api/dashboard', dashboardRouter);
  app.use('/api/admin', adminRouter);

  // Explicit 404 for unknown API paths (never fall through to SPA index.html)
  app.use('/api/*', (_req, res) => {
    res.status(404).json({
      error: {
        code: 'NOT_FOUND',
        message: 'API endpoint not found',
      },
    });
  });

  // Optional static SPA hosting in production single-origin deployments
  if (cfg.serveFrontend) {
    const frontendDist = path.resolve(__dirname, '../../frontend/dist');
    if (fs.existsSync(frontendDist)) {
      app.use(express.static(frontendDist));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(frontendDist, 'index.html'));
      });
    }
  }

  app.use(errorMiddleware);
  return app;
}
