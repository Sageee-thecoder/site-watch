import { Router } from 'express';
import type { AppContext } from '../context.js';
import { authOf, ctxOf } from '../types/request.js';
import { ah } from '../lib/async-handler.js';
import { validate, registerSchema, loginSchema, forgotPasswordSchema, resetPasswordSchema, verifyEmailSchema, emailSchema } from '../lib/validation.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { newId, randomToken, slugify } from '../lib/ids.js';
import { clearSessionCookie, setSessionCookie } from '../lib/cookies.js';
import { rateLimit } from '../lib/rate-limit.js';
import { audit } from '../services/audit.js';
import {
  consumeEmailToken,
  createSession,
  findUserByEmail,
  issueEmailToken,
  resolveAuth,
  revokeAllSessions,
  revokeSession,
} from '../services/auth.js';
import { ConflictError, UnauthorizedError } from '../lib/errors.js';
import { renderEmail } from '../services/email.js';
import { getEntitlements, websiteUsage } from '../services/entitlements.js';
import { logger } from '../lib/logger.js';
import type { Account, AuthContext, User } from '../types/models.js';

let dummyHash: string | null = null;
async function getDummyHash(): Promise<string> {
  if (!dummyHash) dummyHash = await hashPassword('not-a-real-password-9');
  return dummyHash;
}

export async function mePayload(ctx: AppContext, auth: AuthContext) {
  const entitlements = await getEntitlements(ctx.db, auth.account.plan_id);
  const usedWebsites = await websiteUsage(ctx.db, auth.account.id);
  return {
    user: {
      id: auth.user.id,
      name: auth.user.name,
      email: auth.user.email,
      role: auth.user.role,
      emailVerified: auth.user.emailVerifiedAt !== null,
    },
    account: {
      id: auth.account.id,
      name: auth.account.name,
      slug: auth.account.slug,
    },
    plan: {
      id: auth.plan.id,
      name: auth.plan.name,
      priceCents: Number(auth.plan.price_cents),
    },
    entitlements,
    usage: { websites: usedWebsites, maxWebsites: entitlements.maxWebsites },
  };
}

async function sendVerificationEmail(ctx: AppContext, user: { id: string; name: string; email: string }): Promise<void> {
  const token = await issueEmailToken(ctx.db, user.id, 'verify', 24 * 60);
  const link = `${ctx.cfg.appUrl}/verify?token=${encodeURIComponent(token)}`;
  const email = renderEmail({
    title: 'Verify your email address',
    intro: `Hi ${user.name}, welcome to SiteWatch. Confirm your email address to secure your account.`,
    cta: { label: 'Verify email', url: link },
    footnote: 'This link expires in 24 hours. If you did not create a SiteWatch account, ignore this email.',
  });
  try {
    await ctx.mailer.send({ to: user.email, subject: 'Verify your SiteWatch email', ...email });
  } catch (error) {
    logger.error('failed to send verification email', { userId: user.id, error: String(error) });
  }
}

export function authRouter(): Router {
  const router = Router();

  router.get('/csrf', (req, res) => {
    const ctx = ctxOf(req);
    res.json({ csrfToken: req.cookies?.[ctx.cfg.csrfCookie] ?? null });
  });

  router.post(
    '/register',
    rateLimit({ windowMs: 60 * 60_000, max: 5, keyPrefix: 'register' }),
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const input = validate(registerSchema, req.body);
      const existing = await findUserByEmail(ctx.db, input.email);
      if (existing) throw new ConflictError('An account with this email already exists');

      const passwordHash = await hashPassword(input.password);
      const accountId = newId();
      const userId = newId();
      const baseSlug = slugify(input.accountName) || 'workspace';
      let slug = baseSlug;

      for (let attempt = 0; attempt < 3; attempt += 1) {
        const candidate = attempt === 0 ? baseSlug : `${baseSlug}-${randomToken(2).toLowerCase()}`;
        try {
          await ctx.db.transaction(async (tx) => {
            await tx.query('insert into accounts (id, name, slug, plan_id) values ($1,$2,$3,$4)', [
              accountId,
              input.accountName,
              candidate,
              'free',
            ]);
            await tx.query(
              `insert into users (id, account_id, email, name, password_hash, role)
               values ($1,$2,$3,$4,$5,'owner')`,
              [userId, accountId, input.email, input.name, passwordHash],
            );
          });
          slug = candidate;
          break;
        } catch (error) {
          const message = String(error);
          const isUnique = message.includes('duplicate key') || message.includes('unique');
          if (!isUnique || attempt === 2) throw error;
        }
      }

      const { token } = await createSession(ctx.db, userId, {
        ip: req.ip,
        userAgent: req.get('user-agent'),
        days: ctx.cfg.sessionDays,
      });
      setSessionCookie(res, ctx.cfg, token);
      await sendVerificationEmail(ctx, { id: userId, name: input.name, email: input.email });
      await audit(ctx.db, {
        accountId,
        userId,
        action: 'user.registered',
        targetType: 'user',
        targetId: userId,
        ip: req.ip,
      });
      res.status(201).json({
        user: { id: userId, name: input.name, email: input.email, role: 'owner', emailVerified: false },
        account: { id: accountId, name: input.accountName, slug },
      });
    }),
  );

  router.post(
    '/login',
    rateLimit({ windowMs: 15 * 60_000, max: 10, keyPrefix: 'login' }),
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const input = validate(loginSchema, req.body);
      const user = await findUserByEmail(ctx.db, input.email);
      const valid = await verifyPassword(input.password, user?.password_hash ?? (await getDummyHash()));
      if (!user || !valid) throw new UnauthorizedError('Invalid email or password');

      const { token } = await createSession(ctx.db, user.id, {
        ip: req.ip,
        userAgent: req.get('user-agent'),
        days: ctx.cfg.sessionDays,
      });
      setSessionCookie(res, ctx.cfg, token);
      await audit(ctx.db, {
        accountId: user.account_id,
        userId: user.id,
        action: 'user.login',
        targetType: 'session',
        ip: req.ip,
      });
      res.json({
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          emailVerified: user.email_verified_at !== null,
        },
      });
    }),
  );

  router.post(
    '/logout',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const token = req.cookies?.[ctx.cfg.sessionCookie] as string | undefined;
      if (token) {
        const auth = await resolveAuth(ctx.db, token, ctx.cfg.sessionDays);
        if (auth) {
          await revokeSession(ctx.db, auth.sessionId, auth.user.id);
          await audit(ctx.db, {
            accountId: auth.account.id,
            userId: auth.user.id,
            action: 'user.logout',
            ip: req.ip,
          });
        }
      }
      clearSessionCookie(res, ctx.cfg);
      res.status(204).end();
    }),
  );

  router.get(
    '/me',
    (req, _res, next) => {
      // Reuse the standard auth guard inline so this router stays self-contained.
      const ctx = ctxOf(req);
      const token = req.cookies?.[ctx.cfg.sessionCookie] as string | undefined;
      if (!token) return next(new UnauthorizedError());
      resolveAuth(ctx.db, token, ctx.cfg.sessionDays)
        .then((auth) => {
          if (!auth) return next(new UnauthorizedError('Your session has expired. Please sign in again.'));
          req.auth = auth;
          next();
        })
        .catch(next);
    },
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      res.json(await mePayload(ctx, authOf(req)));
    }),
  );

  router.post(
    '/verify-email',
    rateLimit({ windowMs: 15 * 60_000, max: 20, keyPrefix: 'verify' }),
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const { token } = validate(verifyEmailSchema, req.body);
      const userId = await consumeEmailToken(ctx.db, token, 'verify');
      if (!userId) throw new UnauthorizedError('This verification link is invalid or has expired');
      const user = await ctx.db.one<User>('select * from users where id = $1', [userId]);
      if (!user) throw new UnauthorizedError('This verification link is invalid');
      await ctx.db.query('update users set email_verified_at = now(), updated_at = now() where id = $1 and email_verified_at is null', [userId]);
      await audit(ctx.db, {
        accountId: user.account_id,
        userId,
        action: 'user.email_verified',
        targetType: 'user',
        targetId: userId,
        ip: req.ip,
      });
      res.json({ verified: true });
    }),
  );

  router.post(
    '/resend-verification',
    rateLimit({ windowMs: 15 * 60_000, max: 5, keyPrefix: 'resend-verify' }),
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const token = req.cookies?.[ctx.cfg.sessionCookie] as string | undefined;
      const auth = token ? await resolveAuth(ctx.db, token, ctx.cfg.sessionDays) : null;
      if (!auth) throw new UnauthorizedError();
      if (auth.user.emailVerifiedAt) throw new ConflictError('Your email is already verified');
      await sendVerificationEmail(ctx, { id: auth.user.id, name: auth.user.name, email: auth.user.email });
      res.json({ sent: true });
    }),
  );

  router.post(
    '/forgot-password',
    rateLimit({ windowMs: 15 * 60_000, max: 5, keyPrefix: 'forgot' }),
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const input = validate(forgotPasswordSchema, req.body);
      const user = await findUserByEmail(ctx.db, input.email);
      if (user) {
        const token = await issueEmailToken(ctx.db, user.id, 'reset', 60);
        const link = `${ctx.cfg.appUrl}/reset?token=${encodeURIComponent(token)}`;
        const email = renderEmail({
          title: 'Reset your password',
          intro: 'We received a request to reset your SiteWatch password.',
          cta: { label: 'Choose a new password', url: link },
          footnote: 'This link expires in 1 hour. If you did not request it, you can safely ignore this email.',
        });
        try {
          await ctx.mailer.send({ to: user.email, subject: 'Reset your SiteWatch password', ...email });
        } catch (error) {
          logger.error('failed to send password reset email', { userId: user.id, error: String(error) });
        }
      }
      // Always the same answer, to avoid account enumeration.
      res.json({ ok: true, message: 'If an account exists for that email, a reset link has been sent.' });
    }),
  );

  router.post(
    '/reset-password',
    rateLimit({ windowMs: 15 * 60_000, max: 10, keyPrefix: 'reset' }),
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const input = validate(resetPasswordSchema, req.body);
      const userId = await consumeEmailToken(ctx.db, input.token, 'reset');
      if (!userId) throw new UnauthorizedError('This reset link is invalid or has expired');
      const user = await ctx.db.one<User>('select * from users where id = $1', [userId]);
      if (!user) throw new UnauthorizedError('This reset link is invalid');
      const passwordHash = await hashPassword(input.password);
      await ctx.db.query('update users set password_hash = $2, updated_at = now() where id = $1', [userId, passwordHash]);
      await revokeAllSessions(ctx.db, userId);
      await audit(ctx.db, {
        accountId: user.account_id,
        userId,
        action: 'user.password_reset',
        targetType: 'user',
        targetId: userId,
        ip: req.ip,
      });
      res.json({ reset: true });
    }),
  );

  router.get(
    '/sessions',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const token = req.cookies?.[ctx.cfg.sessionCookie] as string | undefined;
      const auth = token ? await resolveAuth(ctx.db, token, ctx.cfg.sessionDays) : null;
      if (!auth) throw new UnauthorizedError();
      const sessions = await ctx.db.query<{ id: string; ip: string | null; user_agent: string | null; created_at: Date; last_used_at: Date; expires_at: Date }>(
        'select id, ip, user_agent, created_at, last_used_at, expires_at from sessions where user_id = $1 order by last_used_at desc',
        [auth.user.id],
      );
      res.json({
        sessions: sessions.rows.map((s) => ({
          id: s.id,
          ip: s.ip,
          userAgent: s.user_agent,
          createdAt: s.created_at,
          lastUsedAt: s.last_used_at,
          expiresAt: s.expires_at,
          current: s.id === auth.sessionId,
        })),
      });
    }),
  );

  router.delete(
    '/sessions/:id',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const token = req.cookies?.[ctx.cfg.sessionCookie] as string | undefined;
      const auth = token ? await resolveAuth(ctx.db, token, ctx.cfg.sessionDays) : null;
      if (!auth) throw new UnauthorizedError();
      await revokeSession(ctx.db, req.params.id, auth.user.id);
      if (req.params.id === auth.sessionId) clearSessionCookie(res, ctx.cfg);
      res.status(204).end();
    }),
  );

  return router;
}
