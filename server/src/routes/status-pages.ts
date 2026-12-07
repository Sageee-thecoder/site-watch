import { Router } from 'express';
import { z } from 'zod';
import { authOf, ctxOf } from '../types/request.js';
import { ah } from '../lib/async-handler.js';
import { validate, statusPageSchema } from '../lib/validation.js';
import { AppError, ConflictError, NotFoundError, ValidationError } from '../lib/errors.js';
import { entitlementsFromPlan, requireFeature } from '../services/entitlements.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { audit } from '../services/audit.js';
import { newId } from '../lib/ids.js';
import { rateLimit } from '../lib/rate-limit.js';
import type { Incident, StatusPage } from '../types/models.js';

interface PageRow extends StatusPage {
  website_count?: string | number;
}

function serializePage(row: PageRow) {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    isPublic: row.is_public,
    hasPassword: row.password_hash !== null,
    accentColor: row.accent_color,
    logoUrl: row.logo_url,
    theme: row.theme,
    websiteCount: row.website_count !== undefined ? Number(row.website_count) : undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function assertWebsitesOwned(accountId: string, websiteIds: string[], db: Awaited<ReturnType<typeof ctxOf>>['db']): Promise<void> {
  if (!websiteIds.length) return;
  const placeholders = websiteIds.map((_, index) => `$${index + 2}`).join(',');
  const rows = await db.query<{ id: string }>(
    `select id from websites where account_id = $1 and id in (${placeholders})`,
    [accountId, ...websiteIds],
  );
  if (rows.rows.length !== new Set(websiteIds).size) throw new ValidationError('One or more websites do not belong to this workspace');
}

export function statusPagesRouter(): Router {
  const router = Router();

  router.get(
    '/',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const rows = await ctx.db.query<PageRow>(
        `select sp.*, (select count(*) from status_page_websites spw where spw.status_page_id = sp.id) as website_count
         from status_pages sp where sp.account_id = $1 order by sp.created_at desc`,
        [auth.account.id],
      );
      res.json({ statusPages: rows.rows.map(serializePage) });
    }),
  );

  router.post(
    '/',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const ent = entitlementsFromPlan(auth.plan);
      requireFeature(ent, 'statusPages', 'Public status pages');
      const input = validate(statusPageSchema, req.body);
      if ((input.accentColor || input.logoUrl) && !ent.customBranding) {
        requireFeature(ent, 'customBranding', 'Custom branding');
      }
      if (input.isPublic === false && !input.password) {
        throw new ValidationError('Private status pages require a password');
      }
      const id = newId();
      if (input.websiteIds) await assertWebsitesOwned(auth.account.id, input.websiteIds, ctx.db);
      const passwordHash = input.isPublic === false && input.password ? await hashPassword(input.password) : null;
      try {
        const page = await ctx.db.transaction(async (tx) => {
          const created = await tx.one<PageRow>(
            `insert into status_pages (id, account_id, slug, title, description, is_public, password_hash, accent_color, logo_url, theme)
             values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning *`,
            [
              id,
              auth.account.id,
              input.slug,
              input.title,
              input.description ?? null,
              input.isPublic ?? true,
              passwordHash,
              input.accentColor ?? '#10b981',
              input.logoUrl || null,
              input.theme ?? 'dark',
            ],
          );
          if (input.websiteIds) {
            for (const [index, websiteId] of input.websiteIds.entries()) {
              await tx.query('insert into status_page_websites (status_page_id, website_id, sort_order) values ($1,$2,$3)', [id, websiteId, index]);
            }
          }
          return created;
        });
        await audit(ctx.db, {
          accountId: auth.account.id,
          userId: auth.user.id,
          action: 'status_page.created',
          targetType: 'status_page',
          targetId: id,
          metadata: { slug: input.slug },
          ip: req.ip,
        });
        res.status(201).json({ statusPage: serializePage(page as PageRow) });
      } catch (error) {
        if (String(error).includes('duplicate key') || String(error).includes('unique')) {
          throw new ConflictError('That status page URL is already taken');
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
      const page = await ctx.db.one<PageRow>('select * from status_pages where id = $1 and account_id = $2', [
        req.params.id,
        auth.account.id,
      ]);
      if (!page) throw new NotFoundError('Status page not found');
      const websites = await ctx.db.query<{ id: string; name: string; url: string; sort_order: number }>(
        `select w.id, w.name, w.url, spw.sort_order from status_page_websites spw
         join websites w on w.id = spw.website_id where spw.status_page_id = $1 order by spw.sort_order`,
        [page.id],
      );
      res.json({ statusPage: { ...serializePage(page), websites: websites.rows } });
    }),
  );

  router.patch(
    '/:id',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const ent = entitlementsFromPlan(auth.plan);
      requireFeature(ent, 'statusPages', 'Public status pages');
      const page = await ctx.db.one<PageRow>('select * from status_pages where id = $1 and account_id = $2', [
        req.params.id,
        auth.account.id,
      ]);
      if (!page) throw new NotFoundError('Status page not found');
      const input = validate(statusPageSchema.partial().omit({ websiteIds: true }), req.body);
      if ((input.accentColor || input.logoUrl) && !ent.customBranding) {
        requireFeature(ent, 'customBranding', 'Custom branding');
      }
      const sets: string[] = [];
      const params: Array<string | boolean | null> = [page.id, auth.account.id];
      const set = (column: string, value: string | boolean | null) => {
        params.push(value);
        sets.push(`${column} = $${params.length}`);
      };
      if (input.title !== undefined) set('title', input.title);
      if (input.slug !== undefined) set('slug', input.slug);
      if (input.description !== undefined) set('description', input.description ?? null);
      if (input.accentColor !== undefined) set('accent_color', input.accentColor);
      if (input.logoUrl !== undefined) set('logo_url', input.logoUrl || null);
      if (input.theme !== undefined) set('theme', input.theme);
      if (input.password !== undefined) {
        set('password_hash', input.password ? await hashPassword(input.password) : null);
      }
      if (input.isPublic !== undefined) {
        set('is_public', input.isPublic);
        if (input.isPublic) set('password_hash', null);
      }
      if (sets.length === 0) {
        res.json({ statusPage: serializePage(page) });
        return;
      }
      try {
        const updated = await ctx.db.one<PageRow>(
          `update status_pages set ${sets.join(', ')}, updated_at = now() where id = $1 and account_id = $2 returning *`,
          params,
        );
        if (!updated) throw new NotFoundError('Status page not found');
        if (!updated.is_public && !updated.password_hash) {
          throw new ValidationError('Private status pages require a password');
        }
        await audit(ctx.db, {
          accountId: auth.account.id,
          userId: auth.user.id,
          action: 'status_page.updated',
          targetType: 'status_page',
          targetId: page.id,
          ip: req.ip,
        });
        res.json({ statusPage: serializePage(updated) });
      } catch (error) {
        if (String(error).includes('duplicate key') || String(error).includes('unique')) {
          throw new ConflictError('That status page URL is already taken');
        }
        throw error;
      }
    }),
  );

  router.put(
    '/:id/websites',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      requireFeature(entitlementsFromPlan(auth.plan), 'statusPages', 'Public status pages');
      const page = await ctx.db.one<{ id: string }>('select id from status_pages where id = $1 and account_id = $2', [
        req.params.id,
        auth.account.id,
      ]);
      if (!page) throw new NotFoundError('Status page not found');
      const input = validate(z.object({ websiteIds: z.array(z.string().uuid()).max(200) }), req.body);
      await assertWebsitesOwned(auth.account.id, input.websiteIds, ctx.db);
      await ctx.db.transaction(async (tx) => {
        await tx.query('delete from status_page_websites where status_page_id = $1', [page.id]);
        for (const [index, websiteId] of input.websiteIds.entries()) {
          await tx.query('insert into status_page_websites (status_page_id, website_id, sort_order) values ($1,$2,$3)', [page.id, websiteId, index]);
        }
      });
      res.json({ updated: true });
    }),
  );

  router.delete(
    '/:id',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const deleted = await ctx.db.query('delete from status_pages where id = $1 and account_id = $2', [
        req.params.id,
        auth.account.id,
      ]);
      if (deleted.rowCount === 0) throw new NotFoundError('Status page not found');
      await audit(ctx.db, {
        accountId: auth.account.id,
        userId: auth.user.id,
        action: 'status_page.deleted',
        targetType: 'status_page',
        targetId: req.params.id,
        ip: req.ip,
      });
      res.status(204).end();
    }),
  );

  return router;
}

export function publicRouter(): Router {
  const router = Router();

  router.get(
    '/status/:slug',
    rateLimit({ windowMs: 60_000, max: 30, keyPrefix: 'public-status' }),
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const page = await ctx.db.one<StatusPage>('select * from status_pages where slug = $1', [req.params.slug]);
      if (!page) throw new NotFoundError('Status page not found');

      if (!page.is_public) {
        const password = req.get('x-status-password');
        if (!password) throw new AppError(401, 'STATUS_PASSWORD_REQUIRED', 'This status page is password protected');
        if (!page.password_hash || !(await verifyPassword(password, page.password_hash))) {
          throw new AppError(401, 'STATUS_PASSWORD_INVALID', 'Incorrect password');
        }
      }

      const websites = await ctx.db.query<{
        id: string;
        name: string;
        url: string;
        enabled: boolean;
        last_status: string;
        last_checked_at: Date | null;
        ssl_valid: boolean | null;
        ssl_expires_at: Date | null;
      }>(
        `select w.id, w.name, w.url, w.enabled, w.last_status, w.last_checked_at, w.ssl_valid, w.ssl_expires_at
         from status_page_websites spw join websites w on w.id = spw.website_id
         where spw.status_page_id = $1 order by spw.sort_order, w.name`,
        [page.id],
      );

      const ids = websites.rows.map((w) => w.id);
      const uptimeById = new Map<string, { h24: number | null; d7: number | null; d30: number | null }>();
      if (ids.length > 0) {
        const placeholders = ids.map((_, index) => `$${index + 2}`).join(',');
        const rows = await ctx.db.query<{
          website_id: string;
          c24: string | number;
          f24: string | number;
          c7: string | number;
          f7: string | number;
          c30: string | number;
          f30: string | number;
        }>(
          `select website_id,
                  sum(case when bucket_start >= $${ids.length + 2} then checks else 0 end) as c24,
                  sum(case when bucket_start >= $${ids.length + 2} then failures else 0 end) as f24,
                  sum(case when bucket_start >= $${ids.length + 3} then checks else 0 end) as c7,
                  sum(case when bucket_start >= $${ids.length + 3} then failures else 0 end) as f7,
                  sum(case when bucket_start >= $${ids.length + 4} then checks else 0 end) as c30,
                  sum(case when bucket_start >= $${ids.length + 4} then failures else 0 end) as f30
           from check_rollups
           where account_id = $1 and website_id in (${placeholders}) and bucket_start >= $${ids.length + 4}
           group by website_id`,
          [
            page.account_id,
            ...ids,
            new Date(Date.now() - 86_400_000),
            new Date(Date.now() - 7 * 86_400_000),
            new Date(Date.now() - 30 * 86_400_000),
          ],
        );
        for (const row of rows.rows) {
          const pct = (c: string | number, f: string | number) => {
            const checks = Number(c);
            const failures = Number(f);
            return checks > 0 ? Number((((checks - failures) / checks) * 100).toFixed(2)) : null;
          };
          uptimeById.set(row.website_id, { h24: pct(row.c24, row.f24), d7: pct(row.c7, row.f7), d30: pct(row.c30, row.f30) });
        }
      }

      const openIncidents = await ctx.db.query<Incident & { website_name: string }>(
        `select i.*, w.name as website_name from incidents i join websites w on w.id = i.website_id
         where i.account_id = $1 and i.status = 'open' order by i.started_at desc`,
        [page.account_id],
      );
      const openForPage = openIncidents.rows.filter((i) => ids.includes(i.website_id));
      const recent = await ctx.db.query<Incident & { website_name: string }>(
        `select i.*, w.name as website_name from incidents i join websites w on w.id = i.website_id
         where i.account_id = $1 and i.status = 'resolved' and i.resolved_at >= now() - interval '14 days'
         order by i.resolved_at desc limit 10`,
        [page.account_id],
      );
      const recentForPage = recent.rows.filter((i) => ids.includes(i.website_id));

      const anyDown = websites.rows.some((w) => w.enabled && w.last_status === 'down');
      const overallStatus = openForPage.length > 0 || anyDown ? 'degraded' : 'operational';

      res.json({
        page: {
          slug: page.slug,
          title: page.title,
          description: page.description,
          theme: page.theme,
          accentColor: page.accent_color,
          logoUrl: page.logo_url,
          isPublic: page.is_public,
        },
        overallStatus,
        websites: websites.rows.map((w) => ({
          id: w.id,
          name: w.name,
          status: w.enabled ? w.last_status : 'paused',
          lastCheckedAt: w.last_checked_at,
          ssl: { valid: w.ssl_valid, expiresAt: w.ssl_expires_at },
          uptime: uptimeById.get(w.id) ?? { h24: null, d7: null, d30: null },
        })),
        activeIncidents: openForPage.map((i) => ({
          id: i.id,
          websiteName: i.website_name,
          startedAt: i.started_at,
          acknowledged: i.acknowledged_at !== null,
        })),
        pastIncidents: recentForPage.map((i) => ({
          id: i.id,
          websiteName: i.website_name,
          startedAt: i.started_at,
          resolvedAt: i.resolved_at,
          durationSeconds: i.duration_seconds,
        })),
        updatedAt: new Date().toISOString(),
      });
    }),
  );

  return router;
}
