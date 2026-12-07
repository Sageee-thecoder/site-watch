import type { Response } from 'express';
import type { Config } from '../config.js';

export function setSessionCookie(res: Response, cfg: Config, token: string): void {
  res.cookie(cfg.sessionCookie, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: cfg.cookieSecure,
    path: '/',
    maxAge: cfg.sessionDays * 86_400_000,
  });
}

export function clearSessionCookie(res: Response, cfg: Config): void {
  res.clearCookie(cfg.sessionCookie, {
    httpOnly: true,
    sameSite: 'lax',
    secure: cfg.cookieSecure,
    path: '/',
  });
}
