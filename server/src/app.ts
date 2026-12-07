import express, { type Express } from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import path from 'node:path';
import { existsSync } from 'node:fs';
import type { AppContext } from './context.js';
import { errorHandler, notFoundHandler, requestLogger } from './middleware/error.js';
import { csrfProtection } from './middleware/csrf.js';
import { requireAuth } from './middleware/auth.js';
import { authRouter } from './routes/auth.js';
import { accountRouter } from './routes/account.js';
import { dashboardRouter } from './routes/dashboard.js';
import { websitesRouter } from './routes/websites.js';
import { clientsRouter } from './routes/clients.js';
import { incidentsRouter } from './routes/incidents.js';
import { statusPagesRouter, publicRouter } from './routes/status-pages.js';
import { reportsRouter } from './routes/reports.js';
import { notificationsRouter } from './routes/notifications.js';
import { billingRouter } from './routes/billing.js';
import { webhooksRouter } from './routes/webhooks.js';
import { rateLimit } from './lib/rate-limit.js';

export function createApp(ctx: AppContext): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', ctx.cfg.isProduction ? 1 : false);

  app.use((req, _res, next) => {
    req.ctx = ctx;
    next();
  });
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'https:'],
          connectSrc: ["'self'"],
          fontSrc: ["'self'", 'data:'],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
        },
      },
      crossOriginEmbedderPolicy: false,
    }),
  );
  app.use(requestLogger());

  // Stripe needs the raw body and signature verification; mount before JSON parsing.
  app.use('/api/webhooks', webhooksRouter());

  app.use(cookieParser());
  app.use(csrfProtection(ctx));
  app.use(express.json({ limit: '1mb' }));
  // Broad abuse ceiling; sensitive routes add stricter per-action limits.
  app.use('/api', rateLimit({ windowMs: 60_000, max: 600, keyPrefix: 'api-global' }));

  app.get('/api/health', async (_req, res) => {
    await ctx.db.query('select 1');
    res.json({ ok: true, service: 'sitewatch', time: new Date().toISOString() });
  });

  app.use('/api/auth', authRouter());
  app.use('/api/public', publicRouter());

  const authed = requireAuth(ctx);
  app.use('/api/account', authed, accountRouter());
  app.use('/api/dashboard', authed, dashboardRouter());
  app.use('/api/websites', authed, websitesRouter());
  app.use('/api/clients', authed, clientsRouter());
  app.use('/api/incidents', authed, incidentsRouter());
  app.use('/api/status-pages', authed, statusPagesRouter());
  app.use('/api/reports', authed, reportsRouter());
  app.use('/api/notifications', authed, notificationsRouter());
  app.use('/api/billing', authed, billingRouter());

  app.use('/api', notFoundHandler);

  const webDist = [
    process.env.WEB_DIST,
    path.resolve(process.cwd(), '../web/dist'),
    path.resolve(process.cwd(), 'web/dist'),
  ].find((candidate): candidate is string => Boolean(candidate) && existsSync(path.join(candidate!, 'index.html')));
  if (webDist) {
    app.use(express.static(webDist, { index: false, maxAge: '1h' }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(webDist, 'index.html'));
    });
  }

  app.use(errorHandler);
  return app;
}
