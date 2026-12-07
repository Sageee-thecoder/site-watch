import { Router } from 'express';
import { z } from 'zod';
import { authOf, ctxOf } from '../types/request.js';
import { ah } from '../lib/async-handler.js';
import { validate, notificationPrefsSchema, emailSchema } from '../lib/validation.js';
import { newId } from '../lib/ids.js';
import { AppError, NotFoundError } from '../lib/errors.js';
import { entitlementsFromPlan, requireFeature } from '../services/entitlements.js';
import type { Notification } from '../types/models.js';

interface PrefsRow {
  email_enabled: boolean;
  downtime: boolean;
  recovery: boolean;
  ssl: boolean;
  domain: boolean;
  reports: boolean;
}

function serializePrefs(row: PrefsRow | null) {
  return {
    emailEnabled: row?.email_enabled ?? true,
    downtime: row?.downtime ?? true,
    recovery: row?.recovery ?? true,
    ssl: row?.ssl ?? true,
    domain: row?.domain ?? true,
    reports: row?.reports ?? true,
  };
}

export function notificationsRouter(): Router {
  const router = Router();

  router.get(
    '/',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const unreadOnly = req.query.unread === 'true';
      const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
      const rows = await ctx.db.query<Notification & { website_name: string | null }>(
        `select n.*, w.name as website_name
         from notifications n left join websites w on w.id = n.website_id
         where n.account_id = $1 and n.user_id = $2 ${unreadOnly ? 'and n.read_at is null' : ''}
         order by n.created_at desc limit $3`,
        [auth.account.id, auth.user.id, limit],
      );
      const unread = await ctx.db.one<{ count: string | number }>(
        'select count(*) as count from notifications where user_id = $1 and read_at is null',
        [auth.user.id],
      );
      res.json({
        notifications: rows.rows.map((n) => ({
          id: n.id,
          type: n.type,
          subject: n.subject,
          body: n.body,
          status: n.status,
          websiteId: n.website_id,
          websiteName: n.website_name,
          incidentId: n.incident_id,
          readAt: n.read_at,
          createdAt: n.created_at,
        })),
        unreadCount: Number(unread?.count ?? 0),
      });
    }),
  );

  router.post(
    '/read-all',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      await ctx.db.query('update notifications set read_at = now() where user_id = $1 and read_at is null', [
        auth.user.id,
      ]);
      res.status(204).end();
    }),
  );

  router.post(
    '/:id/read',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const updated = await ctx.db.one<{ id: string }>(
        'update notifications set read_at = coalesce(read_at, now()) where id = $1 and user_id = $2 returning id',
        [req.params.id, auth.user.id],
      );
      if (!updated) throw new NotFoundError('Notification not found');
      res.status(204).end();
    }),
  );

  router.get(
    '/recipients',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const ent = entitlementsFromPlan(auth.plan);
      if (!ent.advancedNotifications) {
        res.json({ available: false, recipients: [] });
        return;
      }
      const rows = await ctx.db.query<{ id: string; email: string; name: string | null; created_at: Date }>(
        'select id, email, name, created_at from alert_recipients where account_id = $1 and active = true order by created_at asc',
        [auth.account.id],
      );
      res.json({
        available: true,
        recipients: rows.rows.map((row) => ({ id: row.id, email: row.email, name: row.name, createdAt: row.created_at })),
      });
    }),
  );

  router.post(
    '/recipients',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      requireFeature(entitlementsFromPlan(auth.plan), 'advancedNotifications', 'Extra alert recipients');
      const input = validate(z.object({ email: emailSchema, name: z.string().trim().max(120).optional() }), req.body);
      const count = await ctx.db.one<{ count: string | number }>(
        'select count(*) as count from alert_recipients where account_id = $1 and active = true',
        [auth.account.id],
      );
      if (Number(count?.count ?? 0) >= 10) {
        throw new AppError(422, 'RECIPIENT_LIMIT', 'You can add up to 10 extra alert recipients');
      }
      const recipient = await ctx.db.one<{ id: string; email: string; name: string | null; created_at: Date }>(
        `insert into alert_recipients (id, account_id, email, name, active)
         values ($1,$2,$3,$4,true)
         on conflict (account_id, email) do update set active = true, name = coalesce(excluded.name, alert_recipients.name)
         returning id, email, name, created_at`,
        [newId(), auth.account.id, input.email, input.name ?? null],
      );
      res.status(201).json({ recipient });
    }),
  );

  router.delete(
    '/recipients/:id',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      requireFeature(entitlementsFromPlan(auth.plan), 'advancedNotifications', 'Extra alert recipients');
      const deleted = await ctx.db.query('delete from alert_recipients where id = $1 and account_id = $2', [
        req.params.id,
        auth.account.id,
      ]);
      if (deleted.rowCount === 0) throw new NotFoundError('Recipient not found');
      res.status(204).end();
    }),
  );

  router.get(
    '/preferences',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const row = await ctx.db.one<PrefsRow>('select * from notification_preferences where user_id = $1', [
        auth.user.id,
      ]);
      res.json({ preferences: serializePrefs(row) });
    }),
  );

  router.patch(
    '/preferences',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const input = validate(notificationPrefsSchema, req.body);
      const current = await ctx.db.one<PrefsRow>('select * from notification_preferences where user_id = $1', [
        auth.user.id,
      ]);
      const next = { ...serializePrefs(current), ...input };
      await ctx.db.query(
        `insert into notification_preferences
           (id, account_id, user_id, email_enabled, downtime, recovery, ssl, domain, reports)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         on conflict (user_id) do update set
           email_enabled = excluded.email_enabled,
           downtime = excluded.downtime,
           recovery = excluded.recovery,
           ssl = excluded.ssl,
           domain = excluded.domain,
           reports = excluded.reports,
           updated_at = now()`,
        [
          newId(),
          auth.account.id,
          auth.user.id,
          next.emailEnabled,
          next.downtime,
          next.recovery,
          next.ssl,
          next.domain,
          next.reports,
        ],
      );
      res.json({ preferences: next });
    }),
  );

  return router;
}
