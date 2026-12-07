import dotenv from 'dotenv';
import { existsSync } from 'node:fs';
import path from 'node:path';

// Support .env in the package directory as well as at the repo root.
for (const candidate of [
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), '..', '.env'),
  path.resolve(process.cwd(), '..', '..', '.env'),
]) {
  if (existsSync(candidate)) dotenv.config({ path: candidate });
}

function bool(value: string | undefined, fallback = false): boolean {
  if (value === undefined) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
}

function int(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

const env = process.env.NODE_ENV ?? 'development';
const isTest = env === 'test';
const isProduction = env === 'production';
const port = int(process.env.PORT, 4000);

export const config = {
  env,
  isTest,
  isProduction,
  port,
  appUrl: process.env.APP_URL ?? process.env.RENDER_EXTERNAL_URL ?? `http://localhost:${port}`,
  apiUrl: process.env.API_URL ?? process.env.RENDER_EXTERNAL_URL ?? `http://localhost:${port}`,
  databaseUrl: process.env.DATABASE_URL || undefined,
  dataDir: path.resolve(process.env.DATA_DIR ?? 'data'),
  autoMigrate: bool(process.env.AUTO_MIGRATE, true),
  sessionDays: int(process.env.SESSION_DAYS, 30),
  cookieSecure: bool(process.env.COOKIE_SECURE, isProduction),
  sessionCookie: 'sw_session',
  csrfCookie: 'sw_csrf',
  enableEmbeddedWorker: bool(process.env.ENABLE_EMBEDDED_WORKER, !isProduction),
  workerConcurrency: int(process.env.WORKER_CONCURRENCY, 5),
  workerPollMs: int(process.env.WORKER_POLL_MS, 1000),
  checkTimeoutMs: int(process.env.CHECK_TIMEOUT_MS, 10_000),
  allowPrivateTargets: bool(process.env.ALLOW_PRIVATE_TARGETS, false),
  maxRedirects: int(process.env.MAX_REDIRECTS, 5),
  smtp: {
    host: process.env.SMTP_HOST || undefined,
    port: int(process.env.SMTP_PORT, 587),
    secure: bool(process.env.SMTP_SECURE, false),
    user: process.env.SMTP_USER || undefined,
    pass: process.env.SMTP_PASS || undefined,
  },
  mailFrom: process.env.MAIL_FROM ?? 'SiteWatch <alerts@sitewatch.dev>',
  stripe: {
    secretKey: process.env.STRIPE_SECRET_KEY || undefined,
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET || undefined,
    prices: {
      starter: process.env.STRIPE_PRICE_STARTER || undefined,
      professional: process.env.STRIPE_PRICE_PROFESSIONAL || undefined,
      agency: process.env.STRIPE_PRICE_AGENCY || undefined,
    },
  },
  logLevel: process.env.LOG_LEVEL ?? (isTest ? 'error' : 'info'),
} as const;

export type Config = typeof config;
