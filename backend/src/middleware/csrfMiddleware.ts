import type { NextFunction, Request, Response } from 'express';
import type { AppConfig } from '../config.js';
import { timingSafeEqualStrings } from '../utils/crypto.js';
import { ForbiddenError, UnauthorizedError } from '../utils/errors.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function createOriginGuard(cfg: AppConfig) {
  const allowed = new Set([...cfg.corsAllowedOrigins, cfg.appOrigin].filter(Boolean));

  return function originGuard(req: Request, _res: Response, next: NextFunction): void {
    if (SAFE_METHODS.has(req.method.toUpperCase())) {
      next();
      return;
    }

    const origin = req.get('origin');
    if (origin && !allowed.has(origin)) {
      next(new ForbiddenError('Cross-origin request blocked', 'INVALID_ORIGIN'));
      return;
    }

    next();
  };
}

export function requireCsrf(req: Request, _res: Response, next: NextFunction): void {
  if (SAFE_METHODS.has(req.method.toUpperCase())) {
    next();
    return;
  }

  if (!req.auth) {
    next(new UnauthorizedError('Authentication required'));
    return;
  }

  const provided = req.get('x-csrf-token') ?? '';
  if (!provided || !timingSafeEqualStrings(provided, req.auth.csrfToken)) {
    next(new ForbiddenError('Invalid or missing CSRF token', 'INVALID_CSRF_TOKEN'));
    return;
  }

  next();
}
