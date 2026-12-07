import { Router } from 'express';
import { z } from 'zod';
import { authOf, ctxOf } from '../types/request.js';
import { ah } from '../lib/async-handler.js';
import { validate, websiteCreateSchema, websiteUpdateSchema } from '../lib/validation.js';
import { assertSafeUrl } from '../lib/http-check.js';
import {
  assertIntervalAllowed,
  assertWebsiteQuota,
  requireFeature,
  entitlementsFromPlan,
} from '../services/entitlements.js';
import { ConflictError, NotFoundError, ValidationError } from '../lib/errors.js';
import { audit } from '../services/audit.js';
import { enqueue } from '../services/queue.js';
import { websiteDailySeries, websiteUptime, sinceForRange } from '../services/stats.js';
import { rateLimit } from '../lib/rate-limit.js';
import { newId } from '../lib/ids.js';
import type { Incident, Website } from '../types/models.js';
import type { SqlValue } from '../db/index.js';

interface WebsiteRow extends Website {
  client_name: string | null;
  open_incident_id: string | null;
  open_incident_started_at: Date | null;
  checks_window: string | number | null;
  failures_window: string | number | null;
}

function uptimeOf(checks: string | number | null, failures: string | number | null): number | null {
  const c = Number(checks ?? 0);
  const f = Number(failures ?? 0);
  return c > 0 ? Number((((c - f) / c) * 100).toFixed(2)) : null;
}

function serializeWebsite(row: WebsiteRow) {
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    clientId: row.client_id,
    clientName: row.client_name,
    enabled: row.enabled,
    intervalMinutes: row.interval_minutes,
    status: row.enabled ? row.last_status : 'paused',
    lastCheckedAt: row.last_checked_at,
    lastSuccessAt: row.last_success_at,
    lastFailureAt: row.last_failure_at,
    lastResponseMs: row.last_response_ms,
    consecutiveFailures: row.consecutive_failures,
    uptime30d: uptimeOf(row.checks_window, row.failures_window),
    ssl: {
      valid: row.ssl_valid,
      expiresAt: row.ssl_expires_at,
      checkedAt: row.ssl_checked_at,
      error: row.ssl_error,
    },
    domain: {
      expiresAt: row.domain_expires_at,
      source: row.domain_source,
      checkedAt: row.domain_checked_at,
      error: row.domain_error,
    },
    openIncident: row.open_incident_id
      ? { id: row.open_incident_id, startedAt: row.open_incident_started_at }
      : null,
    createdAt: row.created_at,
  };
}

async function getWebsite(ctx: ReturnType<typeof ctxOf>, accountId: string, websiteId: string): Promise<Website> {
  const website = await ctx.db.one<Website>('select * from websites where id = $1 and account_id = $2', [
    websiteId,
    accountId,
  ]);
  if (!website) throw new NotFoundError('Website not found');
  return website;
}

async function assertClientInAccount(ctx: ReturnType<typeof ctxOf>, accountId: string, clientId: string): Promise<void> {
  const client = await ctx.db.one<{ id: string }>('select id from clients where id = $1 and account_id = $2', [
    clientId,
    accountId,
  ]);
  if (!client) throw new ValidationError('Client not found');
}

export function websitesRouter(): Router {
  const router = Router();

  router.get(
    '/',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const page = Math.max(1, Number(req.query.page) || 1);
      const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize) || 50));
      const filterParams: SqlValue[] = [auth.account.id];
      const filters: string[] = ['w.account_id = $1'];
      if (req.query.search) {
        filterParams.push(`%${String(req.query.search).slice(0, 100)}%`);
        filters.push(`(w.name ilike $${filterParams.length} or w.url ilike $${filterParams.length})`);
      }
      if (req.query.clientId) {
        filterParams.push(String(req.query.clientId));
        filters.push(`w.client_id = $${filterParams.length}`);
      }
      if (req.query.status === 'down') filters.push("w.last_status = 'down' and w.enabled = true");
      if (req.query.status === 'up') filters.push("w.last_status = 'up' and w.enabled = true");
      if (req.query.status === 'paused') filters.push('w.enabled = false');
      const where = filters.join(' and ');

      const total = await ctx.db.one<{ count: string | number }>(
        `select count(*) as count from websites w where ${where}`,
        filterParams,
      );
      const sinceIndex = filterParams.length + 1;
      const rows = await ctx.db.query<WebsiteRow>(
        `select w.*, c.name as client_name, i.id as open_incident_id, i.started_at as open_incident_started_at,
                up.checks as checks_window, up.failures as failures_window
         from websites w
         left join clients c on c.id = w.client_id
         left join incidents i on i.website_id = w.id and i.status = 'open'
         left join (
           select website_id, sum(checks) as checks, sum(failures) as failures
           from check_rollups where account_id = $1 and bucket_start >= $${sinceIndex} group by website_id
         ) up on up.website_id = w.id
         where ${where}
         order by w.created_at desc
         limit $${sinceIndex + 1} offset $${sinceIndex + 2}`,
        [...filterParams, sinceForRange('30d', auth.plan.history_days), pageSize, (page - 1) * pageSize],
      );
      res.json({
        websites: rows.rows.map(serializeWebsite),
        total: Number(total?.count ?? 0),
        page,
        pageSize,
      });
    }),
  );

  router.post(
    '/',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const input = validate(websiteCreateSchema, req.body);
      await assertWebsiteQuota(ctx.db, auth.account.id, auth.plan);
      const url = await assertSafeUrl(input.url, ctx.cfg.allowPrivateTargets);
      const interval = input.intervalMinutes ?? auth.plan.min_interval_minutes;
      assertIntervalAllowed(auth.plan, interval);
      if (input.clientId) {
        requireFeature(entitlementsFromPlan(auth.plan), 'clients', 'Client management');
        await assertClientInAccount(ctx, auth.account.id, input.clientId);
      }
      const id = newId();
      try {
        const website = await ctx.db.one<Website>(
          `insert into websites (id, account_id, client_id, name, url, interval_minutes, enabled, next_check_at)
           values ($1,$2,$3,$4,$5,$6,$7, now()) returning *`,
          [id, auth.account.id, input.clientId ?? null, input.name, url.toString(), interval, input.enabled ?? true],
        );
        await audit(ctx.db, {
          accountId: auth.account.id,
          userId: auth.user.id,
          action: 'website.created',
          targetType: 'website',
          targetId: id,
          metadata: { name: input.name, url: url.toString() },
          ip: req.ip,
        });
        await enqueue(ctx.db, 'check:http', { websiteId: id }, { dedupeKey: `check:http:${id}`, maxAttempts: 3 });
        res.status(201).json({
          website: serializeWebsite({
            ...(website as Website),
            client_name: null,
            open_incident_id: null,
            open_incident_started_at: null,
            checks_window: 0,
            failures_window: 0,
          }),
        });
      } catch (error) {
        if (String(error).includes('duplicate key') || String(error).includes('unique')) {
          throw new ConflictError('You are already monitoring this URL');
        }
        throw error;
      }
    }),
  );

  router.get(
    '/:id',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const website = await getWebsite(ctx, auth.account.id, req.params.id);
      const client = website.client_id
        ? await ctx.db.one<{ id: string; name: string; email: string | null }>('select id, name, email from clients where id = $1', [website.client_id])
        : null;
      const [h24, d7, d30, checks, incidents, sslChecks, daily, series, openIncident] = await Promise.all([
        websiteUptime(ctx.db, website.id, sinceForRange('24h', auth.plan.history_days)),
        websiteUptime(ctx.db, website.id, sinceForRange('7d', auth.plan.history_days)),
        websiteUptime(ctx.db, website.id, sinceForRange('30d', auth.plan.history_days)),
        ctx.db.query<{ checked_at: Date; ok: boolean; status_code: number | null; response_ms: number | null; error: string | null }>(
          'select checked_at, ok, status_code, response_ms, error from checks where website_id = $1 order by checked_at desc limit 50',
          [website.id],
        ),
        ctx.db.query<Incident>('select * from incidents where website_id = $1 order by started_at desc limit 20', [website.id]),
        ctx.db.query<{ checked_at: Date; valid: boolean; expires_at: Date | null; days_left: number | null; error: string | null }>(
          'select checked_at, valid, expires_at, days_left, error from ssl_checks where website_id = $1 order by checked_at desc limit 10',
          [website.id],
        ),
        websiteDailySeries(ctx.db, website.id, sinceForRange('30d', auth.plan.history_days)),
        ctx.db.query<{ bucket_start: Date; avg_response_ms: number | null; checks: number; failures: number }>(
          'select bucket_start, avg_response_ms, checks, failures from check_rollups where website_id = $1 and bucket_start >= $2 order by bucket_start asc',
          [website.id, sinceForRange('7d', auth.plan.history_days)],
        ),
        ctx.db.one<Incident>("select * from incidents where website_id = $1 and status = 'open'", [website.id]),
      ]);

      res.json({
        website: {
          ...serializeWebsite({
            ...website,
            client_name: client?.name ?? null,
            open_incident_id: openIncident?.id ?? null,
            open_incident_started_at: openIncident?.started_at ?? null,
            checks_window: null,
            failures_window: null,
          }),
          client: client ? { id: client.id, name: client.name, email: client.email } : null,
          timeoutMs: website.timeout_ms,
          expectedStatusMin: website.expected_status_min,
          expectedStatusMax: website.expected_status_max,
        },
        uptime: { h24, d7, d30 },
        historyDays: auth.plan.history_days,
        checks: checks.rows.map((c) => ({
          checkedAt: c.checked_at,
          ok: c.ok,
          statusCode: c.status_code,
          responseMs: c.response_ms,
          error: c.error,
        })),
        incidents: incidents.rows.map((i) => ({
          id: i.id,
          status: i.status,
          startedAt: i.started_at,
          resolvedAt: i.resolved_at,
          durationSeconds: i.duration_seconds,
          error: i.error,
          acknowledgedAt: i.acknowledged_at,
        })),
        sslChecks: sslChecks.rows.map((s) => ({
          checkedAt: s.checked_at,
          valid: s.valid,
          expiresAt: s.expires_at,
          daysLeft: s.days_left,
          error: s.error,
        })),
        dailySeries: daily,
        responseSeries: series.rows.map((s) => ({
          bucket: new Date(s.bucket_start).toISOString(),
          avgResponseMs: s.avg_response_ms,
          checks: Number(s.checks),
          failures: Number(s.failures),
        })),
      });
    }),
  );

  router.patch(
    '/:id',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const website = await getWebsite(ctx, auth.account.id, req.params.id);
      const input = validate(websiteUpdateSchema, req.body);

      if (input.intervalMinutes !== undefined) assertIntervalAllowed(auth.plan, input.intervalMinutes);
      if (input.clientId) {
        requireFeature(entitlementsFromPlan(auth.plan), 'clients', 'Client management');
        await assertClientInAccount(ctx, auth.account.id, input.clientId);
      }
      if (
        input.expectedStatusMin !== undefined &&
        input.expectedStatusMax !== undefined &&
        input.expectedStatusMin > input.expectedStatusMax
      ) {
        throw new ValidationError('Expected status minimum cannot exceed the maximum');
      }

      const sets: string[] = [];
      const params: SqlValue[] = [website.id, auth.account.id];
      const set = (column: string, value: SqlValue) => {
        params.push(value);
        sets.push(`${column} = $${params.length}`);
      };
      if (input.name !== undefined) set('name', input.name);
      if (input.url !== undefined) {
        const url = await assertSafeUrl(input.url, ctx.cfg.allowPrivateTargets);
        set('url', url.toString());
      }
      if (input.intervalMinutes !== undefined) set('interval_minutes', input.intervalMinutes);
      if (input.clientId !== undefined) set('client_id', input.clientId);
      if (input.enabled !== undefined) {
        set('enabled', input.enabled);
        if (input.enabled) set('next_check_at', new Date());
      }
      if (input.timeoutMs !== undefined) set('timeout_ms', input.timeoutMs);
      if (input.expectedStatusMin !== undefined) set('expected_status_min', input.expectedStatusMin);
      if (input.expectedStatusMax !== undefined) set('expected_status_max', input.expectedStatusMax);

      if (sets.length > 0) {
        try {
          await ctx.db.query(
            `update websites set ${sets.join(', ')}, updated_at = now() where id = $1 and account_id = $2`,
            params,
          );
        } catch (error) {
          if (String(error).includes('duplicate key') || String(error).includes('unique')) {
            throw new ConflictError('You are already monitoring this URL');
          }
          throw error;
        }
        await audit(ctx.db, {
          accountId: auth.account.id,
          userId: auth.user.id,
          action: 'website.updated',
          targetType: 'website',
          targetId: website.id,
          metadata: { fields: Object.keys(input) },
          ip: req.ip,
        });
      }
      res.json({ updated: true });
    }),
  );

  router.delete(
    '/:id',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const result = await ctx.db.query('delete from websites where id = $1 and account_id = $2', [
        req.params.id,
        auth.account.id,
      ]);
      if (result.rowCount === 0) throw new NotFoundError('Website not found');
      await audit(ctx.db, {
        accountId: auth.account.id,
        userId: auth.user.id,
        action: 'website.deleted',
        targetType: 'website',
        targetId: req.params.id,
        ip: req.ip,
      });
      res.status(204).end();
    }),
  );

  router.post(
    '/:id/check',
    rateLimit({ windowMs: 60_000, max: 10, keyPrefix: 'manual-check' }),
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const website = await getWebsite(ctx, auth.account.id, req.params.id);
      if (!website.enabled) throw new ConflictError('Enable monitoring for this website first');
      await enqueue(ctx.db, 'check:http', { websiteId: website.id }, { dedupeKey: `check:http:${website.id}`, maxAttempts: 3 });
      res.status(202).json({ queued: true });
    }),
  );

  router.post(
    '/:id/ssl/check',
    rateLimit({ windowMs: 60_000, max: 10, keyPrefix: 'ssl-check' }),
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const website = await getWebsite(ctx, auth.account.id, req.params.id);
      await enqueue(ctx.db, 'check:ssl', { websiteId: website.id }, { dedupeKey: `check:ssl:${website.id}` });
      res.status(202).json({ queued: true });
    }),
  );

  router.post(
    '/:id/domain/lookup',
    rateLimit({ windowMs: 60_000, max: 10, keyPrefix: 'domain-check' }),
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const website = await getWebsite(ctx, auth.account.id, req.params.id);
      const force = req.body?.force === true;
      if (website.domain_source === 'manual' && !force) {
        throw new ConflictError('A manual expiry date is set. Confirm replacement to run an automatic lookup.', 'MANUAL_DOMAIN_SET');
      }
      if (website.domain_source === 'manual') {
        await ctx.db.query("update websites set domain_source = null where id = $1", [website.id]);
      }
      await enqueue(ctx.db, 'check:domain', { websiteId: website.id }, { dedupeKey: `check:domain:${website.id}` });
      res.status(202).json({ queued: true });
    }),
  );

  router.patch(
    '/:id/domain',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const website = await getWebsite(ctx, auth.account.id, req.params.id);
      const input = validate(
        z.object({ expiresAt: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'), z.null()]) }),
        req.body,
      );
      const expiresAt = input.expiresAt ? new Date(`${input.expiresAt}T00:00:00.000Z`) : null;
      await ctx.db.query(
        `update websites set domain_expires_at = $2, domain_source = $3, domain_checked_at = now(), domain_error = null
         where id = $1`,
        [website.id, expiresAt, expiresAt ? 'manual' : null],
      );
      await audit(ctx.db, {
        accountId: auth.account.id,
        userId: auth.user.id,
        action: 'website.domain_updated',
        targetType: 'website',
        targetId: website.id,
        metadata: { expiresAt: input.expiresAt },
        ip: req.ip,
      });
      res.json({ domain: { expiresAt, source: expiresAt ? 'manual' : null } });
    }),
  );

  router.get(
    '/:id/checks',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const website = await getWebsite(ctx, auth.account.id, req.params.id);
      const since = sinceForRange(String(req.query.range ?? '24h'), auth.plan.history_days);
      const rows = await ctx.db.query<{ checked_at: Date; ok: boolean; status_code: number | null; response_ms: number | null; error: string | null }>(
        `select checked_at, ok, status_code, response_ms, error from checks
         where website_id = $1 and checked_at >= $2 order by checked_at desc limit 500`,
        [website.id, since],
      );
      res.json({
        checks: rows.rows.map((c) => ({
          checkedAt: c.checked_at,
          ok: c.ok,
          statusCode: c.status_code,
          responseMs: c.response_ms,
          error: c.error,
        })),
      });
    }),
  );

  return router;
}
