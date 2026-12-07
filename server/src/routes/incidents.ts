import { Router } from 'express';
import { authOf, ctxOf } from '../types/request.js';
import { ah } from '../lib/async-handler.js';
import { NotFoundError } from '../lib/errors.js';
import { audit } from '../services/audit.js';
import type { SqlValue } from '../db/index.js';

interface IncidentRow {
  id: string;
  website_id: string;
  website_name: string;
  website_url: string;
  client_id: string | null;
  client_name: string | null;
  status: 'open' | 'resolved';
  cause: string;
  error: string | null;
  started_at: Date;
  resolved_at: Date | null;
  duration_seconds: number | null;
  acknowledged_at: Date | null;
}

function serialize(row: IncidentRow) {
  return {
    id: row.id,
    websiteId: row.website_id,
    websiteName: row.website_name,
    websiteUrl: row.website_url,
    clientId: row.client_id,
    clientName: row.client_name,
    status: row.status,
    cause: row.cause,
    error: row.error,
    startedAt: row.started_at,
    resolvedAt: row.resolved_at,
    durationSeconds: row.duration_seconds,
    acknowledgedAt: row.acknowledged_at,
  };
}

export function incidentsRouter(): Router {
  const router = Router();

  router.get(
    '/',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const page = Math.max(1, Number(req.query.page) || 1);
      const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize) || 25));
      const params: SqlValue[] = [auth.account.id];
      const filters = ['i.account_id = $1'];
      if (req.query.status === 'open' || req.query.status === 'resolved') {
        params.push(req.query.status);
        filters.push(`i.status = $${params.length}`);
      }
      if (req.query.websiteId) {
        params.push(String(req.query.websiteId));
        filters.push(`i.website_id = $${params.length}`);
      }
      if (req.query.clientId) {
        params.push(String(req.query.clientId));
        filters.push(`w.client_id = $${params.length}`);
      }
      const where = filters.join(' and ');
      const total = await ctx.db.one<{ count: string | number }>(
        `select count(*) as count from incidents i join websites w on w.id = i.website_id where ${where}`,
        params,
      );
      const rows = await ctx.db.query<IncidentRow>(
        `select i.id, i.website_id, w.name as website_name, w.url as website_url, w.client_id,
                c.name as client_name, i.status, i.cause, i.error, i.started_at, i.resolved_at,
                i.duration_seconds, i.acknowledged_at
         from incidents i
         join websites w on w.id = i.website_id
         left join clients c on c.id = w.client_id
         where ${where}
         order by i.started_at desc
         limit $${params.length + 1} offset $${params.length + 2}`,
        [...params, pageSize, (page - 1) * pageSize],
      );
      res.json({ incidents: rows.rows.map(serialize), total: Number(total?.count ?? 0), page, pageSize });
    }),
  );

  router.get(
    '/:id',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const row = await ctx.db.one<IncidentRow>(
        `select i.id, i.website_id, w.name as website_name, w.url as website_url, w.client_id,
                c.name as client_name, i.status, i.cause, i.error, i.started_at, i.resolved_at,
                i.duration_seconds, i.acknowledged_at
         from incidents i
         join websites w on w.id = i.website_id
         left join clients c on c.id = w.client_id
         where i.id = $1 and i.account_id = $2`,
        [req.params.id, auth.account.id],
      );
      if (!row) throw new NotFoundError('Incident not found');
      const checks = await ctx.db.query<{ checked_at: Date; ok: boolean; status_code: number | null; response_ms: number | null; error: string | null }>(
        `select checked_at, ok, status_code, response_ms, error from checks
         where website_id = $1 and checked_at between $2 and coalesce($3, now()) + interval '5 minutes'
         order by checked_at asc limit 200`,
        [row.website_id, row.started_at, row.resolved_at],
      );
      res.json({
        incident: serialize(row),
        checks: checks.rows.map((c) => ({
          checkedAt: c.checked_at,
          ok: c.ok,
          statusCode: c.status_code,
          responseMs: c.response_ms,
          error: c.error,
        })),
      });
    }),
  );

  router.post(
    '/:id/acknowledge',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const incident = await ctx.db.one<{ id: string; acknowledged_at: Date | null }>(
        'select id, acknowledged_at from incidents where id = $1 and account_id = $2',
        [req.params.id, auth.account.id],
      );
      if (!incident) throw new NotFoundError('Incident not found');
      if (!incident.acknowledged_at) {
        await ctx.db.query('update incidents set acknowledged_at = now() where id = $1', [incident.id]);
        await audit(ctx.db, {
          accountId: auth.account.id,
          userId: auth.user.id,
          action: 'incident.acknowledged',
          targetType: 'incident',
          targetId: incident.id,
          ip: req.ip,
        });
      }
      res.json({ acknowledged: true });
    }),
  );

  return router;
}
