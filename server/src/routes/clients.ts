import { Router } from 'express';
import { authOf, ctxOf } from '../types/request.js';
import { ah } from '../lib/async-handler.js';
import { validate, clientSchema } from '../lib/validation.js';
import { entitlementsFromPlan, requireFeature } from '../services/entitlements.js';
import { audit } from '../services/audit.js';
import { NotFoundError } from '../lib/errors.js';
import { newId } from '../lib/ids.js';
import { sinceForRange } from '../services/stats.js';
import type { Incident, Website } from '../types/models.js';

interface ClientRow {
  id: string;
  name: string;
  company: string | null;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  notes: string | null;
  created_at: Date;
  updated_at: Date;
  website_count?: string | number;
  open_incidents?: string | number;
}

function serializeClient(row: ClientRow) {
  return {
    id: row.id,
    name: row.name,
    company: row.company,
    contactName: row.contact_name,
    email: row.email,
    phone: row.phone,
    notes: row.notes,
    websiteCount: row.website_count !== undefined ? Number(row.website_count) : undefined,
    openIncidents: row.open_incidents !== undefined ? Number(row.open_incidents) : undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function clientsRouter(): Router {
  const router = Router();

  router.use((req, _res, next) => {
    const auth = authOf(req);
    requireFeature(entitlementsFromPlan(auth.plan), 'clients', 'Client management');
    next();
  });

  router.get(
    '/',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const rows = await ctx.db.query<ClientRow>(
        `select c.*,
                (select count(*) from websites w where w.client_id = c.id) as website_count,
                (select count(*) from incidents i join websites w on w.id = i.website_id where w.client_id = c.id and i.status = 'open') as open_incidents
         from clients c where c.account_id = $1 order by c.name asc`,
        [auth.account.id],
      );
      res.json({ clients: rows.rows.map(serializeClient) });
    }),
  );

  router.post(
    '/',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const input = validate(clientSchema, req.body);
      const client = await ctx.db.one<ClientRow>(
        `insert into clients (id, account_id, name, company, contact_name, email, phone, notes)
         values ($1,$2,$3,$4,$5,$6,$7,$8) returning *`,
        [
          newId(),
          auth.account.id,
          input.name,
          input.company ?? null,
          input.contactName ?? null,
          input.email || null,
          input.phone ?? null,
          input.notes ?? null,
        ],
      );
      await audit(ctx.db, {
        accountId: auth.account.id,
        userId: auth.user.id,
        action: 'client.created',
        targetType: 'client',
        targetId: client?.id,
        metadata: { name: input.name },
        ip: req.ip,
      });
      res.status(201).json({ client: serializeClient(client as ClientRow) });
    }),
  );

  router.get(
    '/:id',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const client = await ctx.db.one<ClientRow>('select * from clients where id = $1 and account_id = $2', [
        req.params.id,
        auth.account.id,
      ]);
      if (!client) throw new NotFoundError('Client not found');

      const [websites, incidents, reports, uptime] = await Promise.all([
        ctx.db.query<Website>('select * from websites where client_id = $1 order by name', [client.id]),
        ctx.db.query<Incident & { website_name: string }>(
          `select i.*, w.name as website_name from incidents i join websites w on w.id = i.website_id
           where w.client_id = $1 order by i.started_at desc limit 20`,
          [client.id],
        ),
        ctx.db.query<{ id: string; period_start: string; period_end: string; status: string; created_at: Date; file_size: number | null }>(
          `select id, period_start, period_end, status, created_at, file_size from reports
           where client_id = $1 order by period_start desc limit 12`,
          [client.id],
        ),
        ctx.db.one<{ checks: string | number; failures: string | number }>(
          `select coalesce(sum(cr.checks),0) as checks, coalesce(sum(cr.failures),0) as failures
           from check_rollups cr join websites w on w.id = cr.website_id
           where w.client_id = $1 and cr.bucket_start >= $2`,
          [client.id, sinceForRange('30d', auth.plan.history_days)],
        ),
      ]);
      const checks = Number(uptime?.checks ?? 0);
      const failures = Number(uptime?.failures ?? 0);

      res.json({
        client: serializeClient(client),
        uptime30d: checks > 0 ? Number((((checks - failures) / checks) * 100).toFixed(2)) : null,
        websites: websites.rows.map((w) => ({
          id: w.id,
          name: w.name,
          url: w.url,
          enabled: w.enabled,
          status: w.enabled ? w.last_status : 'paused',
          lastCheckedAt: w.last_checked_at,
          lastResponseMs: w.last_response_ms,
          sslValid: w.ssl_valid,
          sslExpiresAt: w.ssl_expires_at,
          domainExpiresAt: w.domain_expires_at,
        })),
        incidents: incidents.rows.map((i) => ({
          id: i.id,
          websiteId: i.website_id,
          websiteName: i.website_name,
          status: i.status,
          startedAt: i.started_at,
          resolvedAt: i.resolved_at,
          durationSeconds: i.duration_seconds,
          error: i.error,
        })),
        reports: reports.rows.map((r) => ({
          id: r.id,
          periodStart: r.period_start,
          periodEnd: r.period_end,
          status: r.status,
          createdAt: r.created_at,
          fileSize: r.file_size,
        })),
      });
    }),
  );

  router.patch(
    '/:id',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const input = validate(clientSchema.partial(), req.body);
      const sets: string[] = [];
      const params: Array<string | null> = [req.params.id, auth.account.id];
      const set = (column: string, value: string | null) => {
        params.push(value);
        sets.push(`${column} = $${params.length}`);
      };
      if (input.name !== undefined) set('name', input.name);
      if (input.company !== undefined) set('company', input.company);
      if (input.contactName !== undefined) set('contact_name', input.contactName);
      if (input.email !== undefined) set('email', input.email || null);
      if (input.phone !== undefined) set('phone', input.phone);
      if (input.notes !== undefined) set('notes', input.notes);
      if (sets.length === 0) {
        res.json({ updated: true });
        return;
      }
      const updated = await ctx.db.one<ClientRow>(
        `update clients set ${sets.join(', ')}, updated_at = now() where id = $1 and account_id = $2 returning *`,
        params,
      );
      if (!updated) throw new NotFoundError('Client not found');
      await audit(ctx.db, {
        accountId: auth.account.id,
        userId: auth.user.id,
        action: 'client.updated',
        targetType: 'client',
        targetId: updated.id,
        ip: req.ip,
      });
      res.json({ client: serializeClient(updated) });
    }),
  );

  router.delete(
    '/:id',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const deleted = await ctx.db.query('delete from clients where id = $1 and account_id = $2', [
        req.params.id,
        auth.account.id,
      ]);
      if (deleted.rowCount === 0) throw new NotFoundError('Client not found');
      await audit(ctx.db, {
        accountId: auth.account.id,
        userId: auth.user.id,
        action: 'client.deleted',
        targetType: 'client',
        targetId: req.params.id,
        ip: req.ip,
      });
      res.status(204).end();
    }),
  );

  return router;
}
