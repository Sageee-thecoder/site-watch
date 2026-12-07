import type { NextFunction, Request, Response } from 'express';
import { ForbiddenError, UnauthorizedError } from '../lib/errors.js';
import { resolveAuth } from '../services/auth.js';
import type { AppContext } from '../context.js';
import type { AuthContext } from '../types/models.js';

export function requireAuth(ctx: AppContext) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const token = req.cookies?.[ctx.cfg.sessionCookie] as string | undefined;
    if (!token) {
      next(new UnauthorizedError());
      return;
    }
    resolveAuth(ctx.db, token, ctx.cfg.sessionDays)
      .then((auth) => {
        if (!auth) {
          next(new UnauthorizedError('Your session has expired. Please sign in again.'));
          return;
        }
        req.auth = auth;
        next();
      })
      .catch(next);
  };
}

export function requireRole(...roles: Array<AuthContext['user']['role']>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(new UnauthorizedError());
      return;
    }
    if (!roles.includes(req.auth.user.role)) {
      next(new ForbiddenError('Your role does not allow this action'));
      return;
    }
    next();
  };
}
