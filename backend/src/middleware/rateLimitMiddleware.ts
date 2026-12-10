import type { NextFunction, Request, Response } from 'express';
import { TooManyRequestsError } from '../utils/errors.js';

interface Bucket {
  count: number;
  resetAt: number;
}

export interface RateLimiterOptions {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
  maxBuckets?: number;
  keyGenerator?: (req: Request) => string | null;
}

export type RateLimiterMiddleware = ((req: Request, res: Response, next: NextFunction) => void) & {
  getBucketCount: () => number;
};

export function createRateLimiter(options: RateLimiterOptions): RateLimiterMiddleware {
  const buckets = new Map<string, Bucket>();
  const maxBuckets = options.maxBuckets ?? 10_000;
  let lastPruneAt = 0;

  function pruneExpired(now: number, forceSweep: boolean): void {
    if (!forceSweep && buckets.size < Math.min(1000, maxBuckets) && now - lastPruneAt < options.windowMs) {
      return;
    }
    lastPruneAt = now;
    for (const [entryKey, bucket] of buckets.entries()) {
      if (bucket.resetAt <= now) {
        buckets.delete(entryKey);
      }
    }
    // Enforce hard upper bound on map entries to prevent unbounded memory growth under key-churn attacks
    while (buckets.size >= maxBuckets) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey === undefined) break;
      buckets.delete(oldestKey);
    }
  }

  function rateLimiter(req: Request, res: Response, next: NextFunction): void {
    // Allow disabling rate limiter strictly during automated concurrency tests when explicitly requested
    if (process.env.NODE_ENV === 'test' && process.env.DISABLE_RATE_LIMIT_FOR_TESTS === 'true') {
      next();
      return;
    }

    const rawKey = options.keyGenerator
      ? options.keyGenerator(req)
      : req.ip || req.socket.remoteAddress || 'unknown';
    if (!rawKey) {
      next();
      return;
    }

    const now = Date.now();
    const key = `${options.keyPrefix}:${rawKey}`;
    const current = buckets.get(key);

    if (!current || current.resetAt <= now) {
      if (current) {
        buckets.delete(key);
      }
      if (buckets.size >= maxBuckets) {
        pruneExpired(now, true);
      } else {
        pruneExpired(now, false);
      }
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }

    if (current.count >= options.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      next(new TooManyRequestsError());
      return;
    }

    current.count += 1;
    next();
  }

  return Object.assign(rateLimiter, {
    getBucketCount: () => buckets.size,
  });
}
