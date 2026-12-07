import { Router } from 'express';
import { z } from 'zod';
import { existsSync } from 'node:fs';
import { unlink } from 'node:fs/promises';
import { authOf, ctxOf } from '../types/request.js';
import { ah } from '../lib/async-handler.js';
import { validate } from '../lib/validation.js';
import { entitlementsFromPlan, requireFeature } from '../services/entitlements.js';
import { ConflictError, NotFoundError, ValidationError } from '../lib/errors.js';
import { createReport, dateOnly, monthRange, reportFilePath } from '../services/reports.js';
import { audit } from '../services/audit.js';
import type { Report } from '../types/models.js';

function serializeReport(row: Report & { client_name?: string | null }) {
  return {
    id: row.id,
    clientId: row.client_id,
    clientName: row.client_name ?? null,
    periodStart: row.period_start,
    periodEnd: row.period_end,
    status: row.status,
    fileSize: row.file_size,
    error: row.error,
    createdAt: row.created_at,
    generatedAt: row.generated_at,
  };
}

export function reportsRouter(): Router {
  const router = Router();

  router.get(
    '/',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const rows = await ctx.db.query<Report & { client_name: string | null }>(
        `select r.*, c.name as client_name from reports r
         left join clients c on c.id = r.client_id
         where r.account_id = $1 order by r.created_at desc limit 100`,
        [auth.account.id],
      );
      res.json({ reports: rows.rows.map(serializeReport) });
    }),
  );

  router.post(
    '/',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      requireFeature(entitlementsFromPlan(auth.plan), 'pdfReports', 'PDF maintenance reports');
      const input = validate(
        z.object({ month: z.string(), clientId: z.string().uuid().nullable().optional() }),
        req.body,
      );
      try {
        monthRange(input.month);
      } catch (error) {
        throw new ValidationError(error instanceof Error ? error.message : 'Invalid month');
      }
      if (input.clientId) {
        const client = await ctx.db.one<{ id: string }>('select id from clients where id = $1 and account_id = $2', [
          input.clientId,
          auth.account.id,
        ]);
        if (!client) throw new ValidationError('Client not found');
      }
      const report = await createReport(ctx, auth.account.id, input.clientId ?? null, input.month);
      await audit(ctx.db, {
        accountId: auth.account.id,
        userId: auth.user.id,
        action: 'report.requested',
        targetType: 'report',
        targetId: report.id,
        metadata: { month: input.month, clientId: input.clientId ?? null },
        ip: req.ip,
      });
      res.status(202).json({ report: serializeReport(report) });
    }),
  );

  router.get(
    '/:id',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const report = await ctx.db.one<Report & { client_name: string | null }>(
        `select r.*, c.name as client_name from reports r left join clients c on c.id = r.client_id
         where r.id = $1 and r.account_id = $2`,
        [req.params.id, auth.account.id],
      );
      if (!report) throw new NotFoundError('Report not found');
      res.json({ report: { ...serializeReport(report), summary: report.summary } });
    }),
  );

  router.get(
    '/:id/download',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      requireFeature(entitlementsFromPlan(auth.plan), 'pdfReports', 'PDF maintenance reports');
      const report = await ctx.db.one<Report>('select * from reports where id = $1 and account_id = $2', [
        req.params.id,
        auth.account.id,
      ]);
      if (!report) throw new NotFoundError('Report not found');
      if (report.status !== 'ready') throw new ConflictError('Report is not ready yet', 'REPORT_NOT_READY');
      const client = report.client_id
        ? await ctx.db.one<{ name: string }>('select name from clients where id = $1', [report.client_id])
        : null;
      const label = (client?.name ?? auth.account.name).replace(/[^a-zA-Z0-9-_ ]/g, '').replace(/\s+/g, '-');
      const fileName = `sitewatch-${label}-${dateOnly(report.period_start).slice(0, 7)}.pdf`;

      if (report.file_data && report.file_data.length > 0) {
        const buffer = Buffer.from(report.file_data);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
        res.setHeader('Content-Length', String(buffer.length));
        res.send(buffer);
        return;
      }

      // Legacy reports generated before PDFs moved into the database.
      const filePath = reportFilePath(ctx, report);
      if (!filePath || !existsSync(filePath)) throw new NotFoundError('Report file not found');
      res.download(filePath, fileName);
    }),
  );

  router.delete(
    '/:id',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const report = await ctx.db.one<Report>('select * from reports where id = $1 and account_id = $2', [
        req.params.id,
        auth.account.id,
      ]);
      if (!report) throw new NotFoundError('Report not found');
      const filePath = reportFilePath(ctx, report);
      if (filePath && existsSync(filePath)) await unlink(filePath).catch(() => undefined);
      await ctx.db.query('delete from reports where id = $1', [report.id]);
      await audit(ctx.db, {
        accountId: auth.account.id,
        userId: auth.user.id,
        action: 'report.deleted',
        targetType: 'report',
        targetId: report.id,
        ip: req.ip,
      });
      res.status(204).end();
    }),
  );

  return router;
}
