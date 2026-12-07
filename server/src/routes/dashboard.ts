import { Router } from 'express';
import { authOf, ctxOf } from '../types/request.js';
import { ah } from '../lib/async-handler.js';
import { accountUptime, responseTrend, sinceForRange } from '../services/stats.js';
import { getEntitlements, websiteUsage } from '../services/entitlements.js';

interface SiteRow {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
  last_status: string;
  last_checked_at: Date | null;
  last_response_ms: number | null;
  ssl_expires_at: Date | null;
  domain_expires_at: Date | null;
  client_name: string | null;
  open_incident_id: string | null;
  checks_window: string | number | null;
  failures_window: string | number | null;
}

export function dashboardRouter(): Router {
  const router = Router();

  router.get(
    '/',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const since30 = sinceForRange('30d', auth.plan.history_days);
      const since24 = sinceForRange('24h', auth.plan.history_days);

      const [sites, uptime30, uptime24, incidents, notifications, unread, trend, expiring, entitlements, usedWebsites] =
        await Promise.all([
          ctx.db.query<SiteRow>(
            `select w.id, w.name, w.url, w.enabled, w.last_status, w.last_checked_at, w.last_response_ms,
                    w.ssl_expires_at, w.domain_expires_at, c.name as client_name, i.id as open_incident_id,
                    up.checks as checks_window, up.failures as failures_window
             from websites w
             left join clients c on c.id = w.client_id
             left join incidents i on i.website_id = w.id and i.status = 'open'
             left join (
               select website_id, sum(checks) as checks, sum(failures) as failures
               from check_rollups where account_id = $1 and bucket_start >= $2 group by website_id
             ) up on up.website_id = w.id
             where w.account_id = $1
             order by w.name asc`,
            [auth.account.id, since30],
          ),
          accountUptime(ctx.db, auth.account.id, since30),
          accountUptime(ctx.db, auth.account.id, since24),
          ctx.db.query<{ id: string; website_name: string; status: string; started_at: Date; resolved_at: Date | null; duration_seconds: number | null; error: string | null }>(
            `select i.id, w.name as website_name, i.status, i.started_at, i.resolved_at, i.duration_seconds, i.error
             from incidents i join websites w on w.id = i.website_id
             where i.account_id = $1 order by i.started_at desc limit 5`,
            [auth.account.id],
          ),
          ctx.db.query<{ id: string; type: string; subject: string; status: string; read_at: Date | null; created_at: Date }>(
            `select id, type, subject, status, read_at, created_at from notifications
             where user_id = $1 order by created_at desc limit 5`,
            [auth.user.id],
          ),
          ctx.db.one<{ count: string | number }>(
            'select count(*) as count from notifications where user_id = $1 and read_at is null',
            [auth.user.id],
          ),
          responseTrend(ctx.db, auth.account.id, since24),
          ctx.db.query<{ id: string; name: string; ssl_expires_at: Date | null; domain_expires_at: Date | null }>(
            `select id, name, ssl_expires_at, domain_expires_at from websites
             where account_id = $1 and (
               (ssl_expires_at is not null and ssl_expires_at <= now() + interval '30 days') or
               (domain_expires_at is not null and domain_expires_at <= now() + interval '30 days')
             )`,
            [auth.account.id],
          ),
          getEntitlements(ctx.db, auth.account.plan_id),
          websiteUsage(ctx.db, auth.account.id),
        ]);

      const websites = sites.rows;
      const enabled = websites.filter((w) => w.enabled);
      const operational = enabled.filter((w) => w.last_status === 'up').length;
      const down = enabled.filter((w) => w.last_status === 'down').length;
      const unknown = enabled.filter((w) => w.last_status === 'unknown').length;
      const paused = websites.length - enabled.length;

      const expirations = expiring.rows
        .flatMap((row) => {
          const items: Array<{ websiteId: string; websiteName: string; kind: 'ssl' | 'domain'; expiresAt: Date; daysLeft: number }> = [];
          if (row.ssl_expires_at) {
            const expiresAt = new Date(row.ssl_expires_at);
            items.push({
              websiteId: row.id,
              websiteName: row.name,
              kind: 'ssl',
              expiresAt,
              daysLeft: Math.ceil((expiresAt.getTime() - Date.now()) / 86_400_000),
            });
          }
          if (row.domain_expires_at) {
            const expiresAt = new Date(row.domain_expires_at);
            items.push({
              websiteId: row.id,
              websiteName: row.name,
              kind: 'domain',
              expiresAt,
              daysLeft: Math.ceil((expiresAt.getTime() - Date.now()) / 86_400_000),
            });
          }
          return items;
        })
        .sort((a, b) => a.daysLeft - b.daysLeft)
        .slice(0, 20);

      res.json({
        stats: {
          websites: websites.length,
          operational,
          down,
          unknown,
          paused,
          uptime30d: uptime30.uptimePct,
          avgResponseMs24h: uptime24.avgResponseMs,
          checks30d: uptime30.checks,
        },
        plan: {
          id: entitlements.planId,
          name: entitlements.planName,
          maxWebsites: entitlements.maxWebsites,
          usedWebsites,
          historyDays: entitlements.historyDays,
        },
        websites: websites.map((w) => {
          const checks = Number(w.checks_window ?? 0);
          const failures = Number(w.failures_window ?? 0);
          return {
            id: w.id,
            name: w.name,
            url: w.url,
            enabled: w.enabled,
            status: w.enabled ? w.last_status : 'paused',
            lastCheckedAt: w.last_checked_at,
            lastResponseMs: w.last_response_ms,
            uptime30d: checks > 0 ? Number((((checks - failures) / checks) * 100).toFixed(2)) : null,
            sslExpiresAt: w.ssl_expires_at,
            domainExpiresAt: w.domain_expires_at,
            clientName: w.client_name,
            openIncidentId: w.open_incident_id,
          };
        }),
        recentIncidents: incidents.rows.map((i) => ({
          id: i.id,
          websiteName: i.website_name,
          status: i.status,
          startedAt: i.started_at,
          resolvedAt: i.resolved_at,
          durationSeconds: i.duration_seconds,
          error: i.error,
        })),
        recentNotifications: notifications.rows.map((n) => ({
          id: n.id,
          type: n.type,
          subject: n.subject,
          status: n.status,
          readAt: n.read_at,
          createdAt: n.created_at,
        })),
        unreadNotifications: Number(unread?.count ?? 0),
        responseTrend: trend,
        expirations,
        generatedAt: new Date().toISOString(),
      });
    }),
  );

  return router;
}
