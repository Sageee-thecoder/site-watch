import type { NextFunction, Request, Response } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { randomToken } from '../lib/ids.js';
import { ForbiddenError } from '../lib/errors.js';
import type { AppContext } from '../context.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function tokensMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

/**
 * Double-submit CSRF protection plus Origin checking for state-changing
 * requests. The web client sends the readable sw_csrf cookie value in the
 * X-CSRF-Token header. Webhooks are exempt (verified by signature instead).
 */
export function csrfProtection(ctx: AppContext) {
  const allowedOrigins = new Set<string>();
  try {
    allowedOrigins.add(new URL(ctx.cfg.appUrl).origin);
    allowedOrigins.add(new URL(ctx.cfg.apiUrl).origin);
  } catch {
    // Invalid URLs are a configuration problem surfaced elsewhere.
  }

  return (req: Request, res: Response, next: NextFunction): void => {
    const cookieName = ctx.cfg.csrfCookie;
    let token = req.cookies?.[cookieName] as string | undefined;
    if (!token) {
      token = randomToken(24);
      res.cookie(cookieName, token, {
        httpOnly: false,
        sameSite: 'lax',
        secure: ctx.cfg.cookieSecure,
        path: '/',
        maxAge: 7 * 86_400_000,
      });
      if (req.cookies) req.cookies[cookieName] = token;
    }

    if (SAFE_METHODS.has(req.method)) {
      next();
      return;
    }
    if (req.path.startsWith('/api/webhooks')) {
      next();
      return;
    }

    const header = req.get('x-csrf-token');
    if (!header || !tokensMatch(header, token)) {
      next(new ForbiddenError('Invalid or missing CSRF token', 'CSRF_FAILED'));
      return;
    }
    const origin = req.get('origin');
    if (origin && !allowedOrigins.has(origin)) {
      next(new ForbiddenError('Request origin is not allowed', 'ORIGIN_FAILED'));
      return;
    }
    next();
  };
}
