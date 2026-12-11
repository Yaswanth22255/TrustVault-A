import { Router } from 'express';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import type { AuthService } from '../services/authService.js';
import { BadRequestError } from '../utils/errors.js';

const registerSchema = z.object({
  email: z.string().email().max(320),
  password: z
    .string()
    .min(10, 'Password must be at least 10 characters long')
    .max(128, 'Password cannot exceed 128 characters'),
  displayName: z.string().trim().min(2).max(120),
});

const loginSchema = z.object({
  email: z.string().email().max(320),
  password: z.string().min(1).max(128),
});

export function createAuthRouter(params: {
  authService: AuthService;
  cfg: AppConfig;
  requireAuth: ReturnType<typeof import('../middleware/authMiddleware.js').createRequireAuth>;
  requireCsrf: typeof import('../middleware/csrfMiddleware.js').requireCsrf;
  authRateLimiter: import('../middleware/rateLimitMiddleware.js').RateLimiterMiddleware;
  loginAccountRateLimiter?: import('../middleware/rateLimitMiddleware.js').RateLimiterMiddleware;
}): Router {
  const router = Router();
  const { authService, cfg, requireAuth, requireCsrf, authRateLimiter, loginAccountRateLimiter } = params;
  const loginMiddlewares = loginAccountRateLimiter
    ? [authRateLimiter, loginAccountRateLimiter]
    : [authRateLimiter];

  router.post('/register', authRateLimiter, async (req, res, next) => {
    try {
      const parsed = registerSchema.parse(req.body);
      // Role is never accepted from client payloads; always created as USER
      const user = await authService.register({
        email: parsed.email,
        password: parsed.password,
        displayName: parsed.displayName,
      });
      res.status(201).json({ user });
    } catch (err) {
      next(err);
    }
  });

  router.post('/login', ...loginMiddlewares, async (req, res, next) => {
    try {
      const parsed = loginSchema.parse(req.body);
      if (!parsed.email || !parsed.password) {
        throw new BadRequestError('Email and password are required');
      }
      const { rawToken, context } = await authService.login({
        email: parsed.email,
        password: parsed.password,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });

      res.cookie(cfg.cookieName, rawToken, {
        httpOnly: true,
        secure: cfg.cookieSecure,
        sameSite: cfg.cookieSameSite,
        maxAge: cfg.sessionTtlMs,
        path: '/',
      });

      res.status(200).json({
        user: context.user,
        csrfToken: context.csrfToken,
        expiresAt: context.expiresAt,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/logout', requireAuth, requireCsrf, async (req, res, next) => {
    try {
      await authService.logout(req.auth!.sessionId);
      res.clearCookie(cfg.cookieName, {
        httpOnly: true,
        secure: cfg.cookieSecure,
        sameSite: cfg.cookieSameSite,
        path: '/',
      });
      res.status(200).json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.get('/session', async (req, res, next) => {
    try {
      const rawToken = req.cookies?.[cfg.cookieName] as string | undefined;
      if (!rawToken) {
        res.status(200).json({ authenticated: false, user: null });
        return;
      }
      const context = await authService.authenticateToken(rawToken);
      if (!context) {
        res.status(200).json({ authenticated: false, user: null });
        return;
      }
      res.status(200).json({
        authenticated: true,
        user: context.user,
        csrfToken: context.csrfToken,
        expiresAt: context.expiresAt,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/me', requireAuth, (req, res) => {
    res.status(200).json({
      user: req.auth!.user,
      csrfToken: req.auth!.csrfToken,
      expiresAt: req.auth!.expiresAt,
    });
  });

  return router;
}
