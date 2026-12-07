import type { NextFunction, Request, Response } from 'express';
import { RateLimitError } from './errors.js';

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();
let lastSweep = Date.now();

function sweep(now: number): void {
  if (now - lastSweep < 60_000) return;
  lastSweep = now;
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}

export interface RateLimitOptions {
  windowMs: number;
  max: number;
  /** Defaults to the route path + client IP. */
  keyPrefix?: string;
  key?: (req: Request) => string;
}

export function rateLimit(options: RateLimitOptions) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const now = Date.now();
    sweep(now);
    const identity = options.key ? options.key(req) : req.ip ?? 'unknown';
    const key = `${options.keyPrefix ?? req.baseUrl + req.path}:${identity}`;
    const existing = buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }
    existing.count += 1;
    if (existing.count > options.max) {
      const retryAfter = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      next(new RateLimitError(retryAfter));
      return;
    }
    next();
  };
}

/** Test helper. */
export function resetRateLimits(): void {
  buckets.clear();
}
