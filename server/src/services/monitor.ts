import type { AppContext } from '../context.js';
import type { Incident, Website } from '../types/models.js';
import { safeHttpRequest } from '../lib/http-check.js';
import { enqueue } from './queue.js';
import { notifyAccount } from './notifications.js';

const FAILURE_THRESHOLD = 2;
const SSL_REFRESH_MS = 12 * 60 * 60 * 1000;
const DOMAIN_REFRESH_MS = 24 * 60 * 60 * 1000;

export interface CheckOutcome {
  ok: boolean;
  statusCode: number | null;
  responseMs: number | null;
  error: string | null;
  incidentOpened: string | null;
  incidentResolved: string | null;
}

function formatDuration(seconds: number | null): string {
  if (seconds === null || Number.isNaN(seconds)) return 'unknown duration';
  const s = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(s / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${s % 60}s`;
  return `${s}s`;
}

export async function runHttpCheck(ctx: AppContext, websiteId: string): Promise<CheckOutcome | null> {
  const { db, cfg } = ctx;
  const website = await db.one<Website>('select * from websites where id = $1', [websiteId]);
  if (!website || !website.enabled) return null;

  const checkedAt = new Date();
  let statusCode: number | null = null;
  let responseMs: number | null = null;
  let error: string | null = null;

  try {
    const result = await safeHttpRequest(website.url, {
      timeoutMs: Math.min(website.timeout_ms, cfg.checkTimeoutMs + 20_000),
      allowPrivate: cfg.allowPrivateTargets,
    });
    statusCode = result.statusCode;
    responseMs = result.responseMs;
    if (statusCode < website.expected_status_min || statusCode > website.expected_status_max) {
      error = `HTTP ${statusCode} (expected ${website.expected_status_min}-${website.expected_status_max})`;
    }
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
  }

  const ok = error === null && statusCode !== null;
  const bucket = new Date(checkedAt);
  bucket.setUTCMinutes(0, 0, 0);

  const { opened, resolved } = await db.transaction(async (tx) => {
    await tx.query(
      `insert into checks (website_id, account_id, ok, status_code, response_ms, error, checked_at)
       values ($1,$2,$3,$4,$5,$6,$7)`,
      [website.id, website.account_id, ok, statusCode, responseMs, error?.slice(0, 500) ?? null, checkedAt],
    );

    await tx.query(
      `insert into check_rollups (website_id, account_id, bucket_start, checks, failures, avg_response_ms, max_response_ms)
       values ($1,$2,$3,1,$4,$5,$5)
       on conflict (website_id, bucket_start) do update set
         checks = check_rollups.checks + 1,
         failures = check_rollups.failures + excluded.failures,
         avg_response_ms = case
           when excluded.avg_response_ms is null then check_rollups.avg_response_ms
           else ((coalesce(check_rollups.avg_response_ms, 0)::numeric * check_rollups.checks) + excluded.avg_response_ms)
                / (check_rollups.checks + 1)
         end,
         max_response_ms = greatest(coalesce(check_rollups.max_response_ms, 0), coalesce(excluded.max_response_ms, 0))`,
      [website.id, website.account_id, bucket, ok ? 0 : 1, responseMs],
    );

    const updated = await tx.one<{ consecutive_failures: number }>(
      `update websites set
         last_status = $2,
         last_checked_at = $3,
         last_response_ms = $4,
         last_success_at = case when $5 then $3 else last_success_at end,
         last_failure_at = case when $5 then last_failure_at else $3 end,
         consecutive_failures = case when $5 then 0 else consecutive_failures + 1 end,
         updated_at = now()
       where id = $1
       returning consecutive_failures`,
      [website.id, ok ? 'up' : 'down', checkedAt, responseMs, ok],
    );

    const openIncident = await tx.one<Incident>(
      "select * from incidents where website_id = $1 and status = 'open'",
      [website.id],
    );

    let openedIncident: Incident | null = null;
    let resolvedIncident: Incident | null = null;

    if (!ok && Number(updated?.consecutive_failures ?? 0) >= FAILURE_THRESHOLD && !openIncident) {
      openedIncident = await tx.one<Incident>(
        `insert into incidents (id, account_id, website_id, cause, error, started_at)
         values ($1,$2,$3,'http',$4,$5)
         on conflict do nothing
         returning *`,
        [crypto.randomUUID(), website.account_id, website.id, error?.slice(0, 500) ?? 'Check failed', checkedAt],
      );
    } else if (ok && openIncident) {
      resolvedIncident = await tx.one<Incident>(
        `update incidents set
           status = 'resolved',
           resolved_at = $2,
           duration_seconds = greatest(0, floor(extract(epoch from ($2::timestamptz - started_at)))::int)
         where id = $1
         returning *`,
        [openIncident.id, checkedAt],
      );
    } else if (!ok && openIncident && error) {
      await tx.query('update incidents set error = $2 where id = $1', [openIncident.id, error.slice(0, 500)]);
    }

    return { opened: openedIncident, resolved: resolvedIncident };
  });

  const manageUrl = `${cfg.appUrl}/websites/${website.id}`;
  if (opened) {
    await notifyAccount(ctx, {
      accountId: website.account_id,
      websiteId: website.id,
      incidentId: opened.id,
      type: 'INCIDENT_DOWN',
      subject: `Down: ${website.name}`,
      body: [
        `${website.name} (${website.url}) is down.`,
        '',
        `Detected: ${opened.started_at instanceof Date ? opened.started_at.toISOString() : String(opened.started_at)}`,
        `Error: ${error ?? 'No response'}`,
        `Consecutive failed checks: ${FAILURE_THRESHOLD}`,
        '',
        "We'll email you again when it recovers.",
        `View details: ${manageUrl}`,
      ].join('\n'),
    });
  }
  if (resolved) {
    await notifyAccount(ctx, {
      accountId: website.account_id,
      websiteId: website.id,
      incidentId: resolved.id,
      type: 'INCIDENT_RECOVERED',
      subject: `Recovered: ${website.name}`,
      body: [
        `${website.name} (${website.url}) is back online.`,
        '',
        `Recovered: ${resolved.resolved_at instanceof Date ? resolved.resolved_at.toISOString() : String(resolved.resolved_at)}`,
        `Downtime: ${formatDuration(resolved.duration_seconds)}`,
        `View details: ${manageUrl}`,
      ].join('\n'),
    });
  }

  // Roll the SSL and domain checks along with normal monitoring.
  const now = Date.now();
  if (!website.ssl_checked_at || now - new Date(website.ssl_checked_at).getTime() > SSL_REFRESH_MS) {
    await enqueue(db, 'check:ssl', { websiteId: website.id }, { dedupeKey: `check:ssl:${website.id}` });
  }
  if (
    website.domain_source !== 'manual' &&
    (!website.domain_checked_at || now - new Date(website.domain_checked_at).getTime() > DOMAIN_REFRESH_MS)
  ) {
    await enqueue(db, 'check:domain', { websiteId: website.id }, { dedupeKey: `check:domain:${website.id}` });
  }

  return {
    ok,
    statusCode,
    responseMs,
    error,
    incidentOpened: opened?.id ?? null,
    incidentResolved: resolved?.id ?? null,
  };
}
