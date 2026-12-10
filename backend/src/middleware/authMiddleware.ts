import type { NextFunction, Request, Response } from 'express';
import type { AppConfig } from '../config.js';
import type { AuthService, AuthSessionContext } from '../services/authService.js';
import { ForbiddenError, UnauthorizedError } from '../utils/errors.js';

declare global {
  namespace Express {
    interface Request {
      auth?: AuthSessionContext;
    }
  }
}

export function createRequireAuth(authService: AuthService, cfg: AppConfig) {
  return async function requireAuth(
    req: Request,
    _res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const rawToken = req.cookies?.[cfg.cookieName] as string | undefined;
      if (!rawToken) {
        throw new UnauthorizedError('Authentication required', 'NO_SESSION');
      }
      const context = await authService.authenticateToken(rawToken);
      if (!context) {
        throw new UnauthorizedError('Session is invalid or expired', 'INVALID_SESSION');
      }
      req.auth = context;
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction): void {
  if (!req.auth) {
    next(new UnauthorizedError('Authentication required'));
    return;
  }
  if (req.auth.user.role !== 'ADMIN') {
    next(new ForbiddenError('Administrator privileges required'));
    return;
  }
  next();
}
