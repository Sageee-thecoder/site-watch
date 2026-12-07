import type { Request } from 'express';
import type { AuthContext } from '../types/models.js';
import type { AppContext } from '../context.js';

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
      rawBody?: Buffer;
      ctx?: AppContext;
    }
  }
}

export function authOf(req: Request): AuthContext {
  if (!req.auth) throw new Error('requireAuth middleware missing');
  return req.auth;
}

export function ctxOf(req: Request): AppContext {
  if (!req.ctx) throw new Error('App context missing');
  return req.ctx;
}

export {};
