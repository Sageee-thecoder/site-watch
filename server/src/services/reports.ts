import PDFDocument from 'pdfkit';
import path from 'node:path';
import type { AppContext } from '../context.js';
import type { Account, Client, Incident, Plan, Report, Website } from '../types/models.js';
import { newId } from '../lib/ids.js';
import { enqueue } from './queue.js';
import { logger } from '../lib/logger.js';
import { entitlementsFromPlan } from './entitlements.js';

export interface ReportWebsiteSummary {
  id: string;
  name: string;
  url: string;
  uptimePct: number | null;
  checks: number;
  failures: number;
  avgResponseMs: number | null;
  incidents: number;
  downtimeSeconds: number;
  sslValid: boolean | null;
  sslExpiresAt: string | null;
  domainExpiresAt: string | null;
  domainSource: string | null;
}

export interface ReportSummary {
  period: { start: string; end: string; label: string };
  client: { id: string; name: string } | null;
  account: { name: string };
  totals: {
    websites: number;
    uptimePct: number | null;
    checks: number;
    incidents: number;
    downtimeSeconds: number;
    avgResponseMs: number | null;
  };
  websites: ReportWebsiteSummary[];
  incidents: Array<{ website: string; startedAt: string; resolvedAt: string | null; durationSeconds: number | null; error: string | null }>;
  generatedAt: string;
}

export function dateOnly(value: string | Date): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

export function monthRange(month: string): { start: Date; end: Date; startDate: string; endDate: string; label: string } {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('Month must be formatted as YYYY-MM');
  const start = new Date(`${month}-01T00:00:00.000Z`);
  if (Number.isNaN(start.getTime())) throw new Error('Invalid month');
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
  const endDate = new Date(end.getTime() - 86_400_000).toISOString().slice(0, 10);
  const label = start.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return { start, end, startDate: `${month}-01`, endDate, label };
}

function overlapSeconds(incident: Incident, periodStart: Date, periodEnd: Date, now: Date): number {
  const from = Math.max(periodStart.getTime(), new Date(incident.started_at).getTime());
  const to = Math.min(periodEnd.getTime(), incident.resolved_at ? new Date(incident.resolved_at).getTime() : now.getTime());
  return Math.max(0, Math.floor((to - from) / 1000));
}

export async function buildReportSummary(
  ctx: AppContext,
  accountId: string,
  clientId: string | null,
  month: string,
): Promise<ReportSummary> {
  const { db } = ctx;
  const range = monthRange(month);
  const now = new Date();

  const account = await db.one<Account>('select * from accounts where id = $1', [accountId]);
  if (!account) throw new Error('Account not found');
  const client = clientId ? await db.one<Client>('select * from clients where id = $1 and account_id = $2', [clientId, accountId]) : null;

  const websites = await db.query<Website>(
    clientId
      ? 'select * from websites where account_id = $1 and client_id = $2 order by name'
      : 'select * from websites where account_id = $1 order by name',
    clientId ? [accountId, clientId] : [accountId],
  );
  const websiteIds = new Set(websites.rows.map((w) => w.id));

  const stats = await db.query<{
    website_id: string;
    checks: string | number;
    failures: string | number;
    avg: string | number | null;
  }>(
    `select website_id, coalesce(sum(checks),0) as checks, coalesce(sum(failures),0) as failures,
            case when sum(checks) > 0 then sum(coalesce(avg_response_ms,0)::numeric * checks) / sum(checks) else null end as avg
     from check_rollups
     where account_id = $1 and bucket_start >= $2 and bucket_start < $3
     group by website_id`,
    [accountId, range.start, range.end],
  );
  const statsByWebsite = new Map(stats.rows.map((row) => [row.website_id, row]));

  const incidentRows = await db.query<Incident>(
    `select * from incidents
     where account_id = $1 and started_at < $3 and coalesce(resolved_at, now()) >= $2
     order by started_at desc`,
    [accountId, range.start, range.end],
  );
  const incidents = incidentRows.rows.filter((incident) => websiteIds.has(incident.website_id));
  const websiteName = new Map(websites.rows.map((w) => [w.id, w.name]));

  const websiteSummaries: ReportWebsiteSummary[] = websites.rows.map((website) => {
    const row = statsByWebsite.get(website.id);
    const checks = Number(row?.checks ?? 0);
    const failures = Number(row?.failures ?? 0);
    const siteIncidents = incidents.filter((incident) => incident.website_id === website.id);
    return {
      id: website.id,
      name: website.name,
      url: website.url,
      uptimePct: checks > 0 ? Number((((checks - failures) / checks) * 100).toFixed(2)) : null,
      checks,
      failures,
      avgResponseMs: row?.avg != null ? Math.round(Number(row.avg)) : null,
      incidents: siteIncidents.length,
      downtimeSeconds: siteIncidents.reduce((sum, incident) => sum + overlapSeconds(incident, range.start, range.end, now), 0),
      sslValid: website.ssl_valid,
      sslExpiresAt: website.ssl_expires_at ? new Date(website.ssl_expires_at).toISOString() : null,
      domainExpiresAt: website.domain_expires_at ? new Date(website.domain_expires_at).toISOString() : null,
      domainSource: website.domain_source,
    };
  });

  const totalChecks = websiteSummaries.reduce((sum, w) => sum + w.checks, 0);
  const totalFailures = websiteSummaries.reduce((sum, w) => sum + w.failures, 0);
  const weightedResponse = websiteSummaries.reduce((sum, w) => sum + (w.avgResponseMs ?? 0) * w.checks, 0);
  const totals = {
    websites: websiteSummaries.length,
    uptimePct: totalChecks > 0 ? Number((((totalChecks - totalFailures) / totalChecks) * 100).toFixed(2)) : null,
    checks: totalChecks,
    incidents: incidents.length,
    downtimeSeconds: websiteSummaries.reduce((sum, w) => sum + w.downtimeSeconds, 0),
    avgResponseMs: totalChecks > 0 ? Math.round(weightedResponse / totalChecks) : null,
  };

  return {
    period: { start: range.startDate, end: range.endDate, label: range.label },
    client: client ? { id: client.id, name: client.name } : null,
    account: { name: account.name },
    totals,
    websites: websiteSummaries,
    incidents: incidents.slice(0, 50).map((incident) => ({
      website: websiteName.get(incident.website_id) ?? 'Unknown website',
      startedAt: new Date(incident.started_at).toISOString(),
      resolvedAt: incident.resolved_at ? new Date(incident.resolved_at).toISOString() : null,
      durationSeconds: incident.duration_seconds,
      error: incident.error,
    })),
    generatedAt: new Date().toISOString(),
  };
}

function formatDuration(seconds: number): string {
  if (!seconds || seconds <= 0) return '0m';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return `${Math.floor(seconds)}s`;
}

function formatDate(value: string | Date | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

const COLORS = {
  ink: '#0f172a',
  body: '#334155',
  muted: '#64748b',
  border: '#e2e8f0',
  accent: '#047857',
  accentSoft: '#ecfdf5',
  red: '#b91c1c',
  amber: '#b45309',
  white: '#ffffff',
};

function uptimeColor(pct: number | null): string {
  if (pct === null) return COLORS.muted;
  if (pct >= 99.9) return COLORS.accent;
  if (pct >= 99) return COLORS.amber;
  return COLORS.red;
}

export async function renderReportPdf(
  summary: ReportSummary,
  options: { whiteLabel: boolean; accountName: string; accentColor?: string },
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: `SiteWatch maintenance report ${summary.period.label}`, Author: options.accountName } });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageWidth = doc.page.width;
    const left = 48;
    const contentWidth = pageWidth - left * 2;
    const bottom = doc.page.height - 70;
    const brand = options.whiteLabel ? options.accountName : 'SiteWatch';
    const accent = options.accentColor ?? COLORS.accent;

    // Header band
    doc.rect(0, 0, pageWidth, 120).fill(COLORS.ink);
    doc.fillColor(COLORS.white).font('Helvetica-Bold').fontSize(18).text(brand, left, 40, { width: contentWidth - 160 });
    doc.font('Helvetica').fontSize(9).fillColor('#94a3b8').text('WEBSITE MAINTENANCE REPORT', left, 68);
    doc.fontSize(9).fillColor('#cbd5e1').text(summary.period.label, pageWidth - left - 160, 40, { width: 160, align: 'right' });
    doc.fillColor(accent).circle(pageWidth - left - 8, 45, 4).fill();

    let y = 148;
    doc.fillColor(COLORS.ink).font('Helvetica-Bold').fontSize(20).text('Monthly maintenance report', left, y, { width: contentWidth });
    y = doc.y + 6;
    doc.font('Helvetica').fontSize(10).fillColor(COLORS.muted)
      .text(`Prepared for ${summary.client?.name ?? summary.account.name}`, left, y)
      .text(`Monitoring period ${formatDate(summary.period.start)} – ${formatDate(summary.period.end)}`, left, doc.y + 2);
    y = doc.y + 22;

    // Summary metric cards
    const gap = 10;
    const cardWidth = (contentWidth - gap * 3) / 4;
    const metrics: Array<{ label: string; value: string; color: string }> = [
      { label: 'UPTIME', value: summary.totals.uptimePct !== null ? `${summary.totals.uptimePct}%` : 'No data', color: uptimeColor(summary.totals.uptimePct) },
      { label: 'INCIDENTS', value: String(summary.totals.incidents), color: summary.totals.incidents > 0 ? COLORS.red : COLORS.accent },
      { label: 'DOWNTIME', value: formatDuration(summary.totals.downtimeSeconds), color: summary.totals.downtimeSeconds > 0 ? COLORS.amber : COLORS.accent },
      { label: 'AVG RESPONSE', value: summary.totals.avgResponseMs !== null ? `${summary.totals.avgResponseMs} ms` : 'No data', color: COLORS.ink },
    ];
    metrics.forEach((metric, index) => {
      const x = left + index * (cardWidth + gap);
      doc.roundedRect(x, y, cardWidth, 64, 6).fillAndStroke('#f8fafc', COLORS.border);
      doc.fillColor(COLORS.muted).font('Helvetica-Bold').fontSize(7).text(metric.label, x + 10, y + 11, { width: cardWidth - 20 });
      doc.fillColor(metric.color).font('Helvetica-Bold').fontSize(15).text(metric.value, x + 10, y + 26, { width: cardWidth - 20 });
    });
    y += 88;

    // Website table
    doc.fillColor(COLORS.ink).font('Helvetica-Bold').fontSize(12).text('Monitored websites', left, y);
    y += 20;
    const columns = [
      { key: 'site', label: 'WEBSITE', width: 210, align: 'left' as const },
      { key: 'uptime', label: 'UPTIME', width: 65, align: 'right' as const },
      { key: 'incidents', label: 'INC.', width: 45, align: 'right' as const },
      { key: 'downtime', label: 'DOWNTIME', width: 70, align: 'right' as const },
      { key: 'response', label: 'AVG', width: 62, align: 'right' as const },
    ];
    const scale = contentWidth / columns.reduce((sum, c) => sum + c.width, 0);
    columns.forEach((c) => (c.width = c.width * scale));

    const drawTableHeader = (): void => {
      doc.rect(left, y, contentWidth, 22).fill('#f1f5f9');
      let x = left + 8;
      doc.font('Helvetica-Bold').fontSize(7).fillColor(COLORS.muted);
      for (const column of columns) {
        doc.text(column.label, x, y + 8, { width: column.width - 8, align: column.align });
        x += column.width;
      }
      y += 22;
    };
    drawTableHeader();

    if (summary.websites.length === 0) {
      doc.font('Helvetica').fontSize(9).fillColor(COLORS.muted).text('No websites were in scope for this period.', left + 8, y + 10);
      y += 30;
    }

    summary.websites.forEach((website, index) => {
      if (y + 34 > bottom) {
        doc.addPage();
        y = 60;
        drawTableHeader();
      }
      if (index % 2 === 1) doc.rect(left, y, contentWidth, 34).fill('#fbfdff');
      doc.moveTo(left, y + 34).lineTo(left + contentWidth, y + 34).lineWidth(0.5).strokeColor(COLORS.border).stroke();
      let x = left + 8;
      doc.fillColor(COLORS.ink).font('Helvetica-Bold').fontSize(8.5)
        .text(truncate(website.name, 42), x, y + 7, { width: columns[0].width - 10, lineBreak: false });
      doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7)
        .text(truncate(website.url.replace(/^https?:\/\//, ''), 52), x, y + 19, { width: columns[0].width - 10, lineBreak: false });
      x += columns[0].width;
      const values = [
        { text: website.uptimePct !== null ? `${website.uptimePct}%` : 'No data', color: uptimeColor(website.uptimePct) },
        { text: String(website.incidents), color: website.incidents > 0 ? COLORS.red : COLORS.body },
        { text: formatDuration(website.downtimeSeconds), color: website.downtimeSeconds > 0 ? COLORS.amber : COLORS.body },
        { text: website.avgResponseMs !== null ? `${website.avgResponseMs} ms` : '—', color: COLORS.body },
      ];
      values.forEach((value, i) => {
        doc.fillColor(value.color).font('Helvetica-Bold').fontSize(8.5)
          .text(value.text, x, y + 12, { width: columns[i + 1].width - 8, align: 'right' });
        x += columns[i + 1].width;
      });
      y += 34;
    });
    y += 22;

    // SSL + domain snapshot
    if (y + 60 > bottom) {
      doc.addPage();
      y = 60;
    }
    doc.fillColor(COLORS.ink).font('Helvetica-Bold').fontSize(12).text('SSL & domain status', left, y);
    y += 18;
    for (const website of summary.websites) {
      if (y + 22 > bottom) {
        doc.addPage();
        y = 60;
      }
      const ssl =
        website.sslValid === true
          ? `SSL valid${website.sslExpiresAt ? ` until ${formatDate(website.sslExpiresAt)}` : ''}`
          : website.sslValid === false
            ? 'SSL problem'
            : 'SSL not checked';
      const domain = website.domainExpiresAt
        ? `domain renews ${formatDate(website.domainExpiresAt)}${website.domainSource === 'manual' ? ' (manual)' : ''}`
        : 'domain expiry not set';
      doc.font('Helvetica-Bold').fontSize(8).fillColor(COLORS.body).text(truncate(website.name, 34), left, y, { width: 160, lineBreak: false });
      doc.font('Helvetica').fontSize(8).fillColor(website.sslValid === false ? COLORS.red : COLORS.muted)
        .text(`${ssl} · ${domain}`, left + 165, y, { width: contentWidth - 165, lineBreak: false });
      y += 15;
    }
    y += 16;

    // Incidents
    if (summary.incidents.length > 0) {
      if (y + 50 > bottom) {
        doc.addPage();
        y = 60;
      }
      doc.fillColor(COLORS.ink).font('Helvetica-Bold').fontSize(12).text('Incident log', left, y);
      y += 18;
      for (const incident of summary.incidents.slice(0, 18)) {
        if (y + 26 > bottom) {
          doc.addPage();
          y = 60;
        }
        doc.font('Helvetica-Bold').fontSize(8).fillColor(COLORS.body)
          .text(truncate(incident.website, 34), left, y, { width: 150, lineBreak: false });
        doc.font('Helvetica').fontSize(8).fillColor(COLORS.muted)
          .text(`${formatDate(incident.startedAt)} · ${incident.durationSeconds !== null ? formatDuration(incident.durationSeconds) : 'ongoing'} · ${truncate(incident.error ?? 'No response', 60)}`, left + 155, y, {
            width: contentWidth - 155,
            lineBreak: false,
          });
        y += 15;
      }
    }

    // Footer
    const footer = `${brand} · Report generated ${formatDate(summary.generatedAt)} · ${summary.totals.checks.toLocaleString('en-US')} checks performed`;
    doc.font('Helvetica').fontSize(7).fillColor(COLORS.muted).text(footer, left, doc.page.height - 40, { width: contentWidth, align: 'center' });
    doc.end();
  });
}

export async function createReport(
  ctx: AppContext,
  accountId: string,
  clientId: string | null,
  month: string,
): Promise<Report> {
  const range = monthRange(month);
  const id = newId();
  const report = await ctx.db.one<Report>(
    `insert into reports (id, account_id, client_id, period_start, period_end, status)
     values ($1,$2,$3,$4,$5,'pending') returning *`,
    [id, accountId, clientId, range.startDate, range.endDate],
  );
  if (!report) throw new Error('Failed to create report');
  await enqueue(ctx.db, 'report:generate', { reportId: id }, { dedupeKey: `report:generate:${id}`, maxAttempts: 3 });
  return report;
}

export async function generateReport(ctx: AppContext, reportId: string): Promise<void> {
  const report = await ctx.db.one<Report>('select * from reports where id = $1', [reportId]);
  if (!report) return;
  if (report.status === 'ready') return;
  await ctx.db.query("update reports set status = 'generating', error = null where id = $1", [reportId]);
  try {
    const month = dateOnly(report.period_start).slice(0, 7);
    const summary = await buildReportSummary(ctx, report.account_id, report.client_id, month);
    const account = await ctx.db.one<Account>('select * from accounts where id = $1', [report.account_id]);
    const plan = account ? await ctx.db.one<Plan>('select * from plans where id = $1', [account.plan_id]) : null;
    const entitlements = plan ? entitlementsFromPlan(plan) : null;
    const pdf = await renderReportPdf(summary, {
      whiteLabel: entitlements?.whiteLabel === true,
      accountName: account?.name ?? 'SiteWatch',
    });

    // Store the PDF in the database: API and worker are separate services in
    // production and do not share a filesystem.
    await ctx.db.query(
      `update reports set status = 'ready', summary = $2::jsonb, file_data = $3, file_size = $4,
         file_path = null, generated_at = now()
       where id = $1`,
      [reportId, JSON.stringify(summary), pdf, pdf.length],
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await ctx.db.query("update reports set status = 'failed', error = $2 where id = $1", [reportId, message.slice(0, 1000)]);
    logger.error('report generation failed', { reportId, error: message });
    throw error;
  }
}

export function reportFilePath(ctx: AppContext, report: Report): string | null {
  if (!report.file_path) return null;
  const safeName = path.basename(report.file_path);
  return path.join(ctx.cfg.dataDir, 'reports', safeName);
}

export async function getReportSummary(report: Report): Promise<ReportSummary | null> {
  if (!report.summary) return null;
  return report.summary as unknown as ReportSummary;
}
