import type { Db } from '../db/index.js';

export interface UptimeStats {
  checks: number;
  failures: number;
  uptimePct: number | null;
  avgResponseMs: number | null;
}

function toStats(row: { checks: string | number; failures: string | number; avg: string | number | null } | null): UptimeStats {
  const checks = Number(row?.checks ?? 0);
  const failures = Number(row?.failures ?? 0);
  return {
    checks,
    failures,
    uptimePct: checks > 0 ? Number((((checks - failures) / checks) * 100).toFixed(2)) : null,
    avgResponseMs: row?.avg != null ? Math.round(Number(row.avg)) : null,
  };
}

export async function websiteUptime(db: Db, websiteId: string, since: Date): Promise<UptimeStats> {
  const row = await db.one<{ checks: string | number; failures: string | number; avg: string | number | null }>(
    `select coalesce(sum(checks), 0) as checks,
            coalesce(sum(failures), 0) as failures,
            case when coalesce(sum(checks), 0) > 0
                 then sum(coalesce(avg_response_ms, 0)::numeric * checks) / sum(checks)
                 else null end as avg
     from check_rollups
     where website_id = $1 and bucket_start >= $2`,
    [websiteId, since],
  );
  return toStats(row);
}

export async function accountUptime(db: Db, accountId: string, since: Date): Promise<UptimeStats> {
  const row = await db.one<{ checks: string | number; failures: string | number; avg: string | number | null }>(
    `select coalesce(sum(checks), 0) as checks,
            coalesce(sum(failures), 0) as failures,
            case when coalesce(sum(checks), 0) > 0
                 then sum(coalesce(avg_response_ms, 0)::numeric * checks) / sum(checks)
                 else null end as avg
     from check_rollups
     where account_id = $1 and bucket_start >= $2`,
    [accountId, since],
  );
  return toStats(row);
}

export interface TrendPoint {
  bucket: string;
  checks: number;
  failures: number;
  avgResponseMs: number | null;
}

export async function responseTrend(db: Db, accountId: string, since: Date): Promise<TrendPoint[]> {
  const rows = await db.query<{
    bucket: Date;
    checks: string | number;
    failures: string | number;
    avg: string | number | null;
  }>(
    `select bucket_start as bucket,
            sum(checks) as checks,
            sum(failures) as failures,
            case when sum(checks) > 0
                 then sum(coalesce(avg_response_ms, 0)::numeric * checks) / sum(checks)
                 else null end as avg
     from check_rollups
     where account_id = $1 and bucket_start >= $2
     group by bucket_start
     order by bucket_start asc`,
    [accountId, since],
  );
  return rows.rows.map((row) => ({
    bucket: new Date(row.bucket).toISOString(),
    checks: Number(row.checks),
    failures: Number(row.failures),
    avgResponseMs: row.avg != null ? Math.round(Number(row.avg)) : null,
  }));
}

export async function websiteDailySeries(
  db: Db,
  websiteId: string,
  since: Date,
): Promise<Array<{ day: string; uptimePct: number | null; avgResponseMs: number | null }>> {
  const rows = await db.query<{
    day: string;
    checks: string | number;
    failures: string | number;
    avg: string | number | null;
  }>(
    `select to_char(bucket_start, 'YYYY-MM-DD') as day,
            sum(checks) as checks,
            sum(failures) as failures,
            case when sum(checks) > 0
                 then sum(coalesce(avg_response_ms, 0)::numeric * checks) / sum(checks)
                 else null end as avg
     from check_rollups
     where website_id = $1 and bucket_start >= $2
     group by 1
     order by 1 asc`,
    [websiteId, since],
  );
  return rows.rows.map((row) => {
    const checks = Number(row.checks);
    const failures = Number(row.failures);
    return {
      day: row.day,
      uptimePct: checks > 0 ? Number((((checks - failures) / checks) * 100).toFixed(2)) : null,
      avgResponseMs: row.avg != null ? Math.round(Number(row.avg)) : null,
    };
  });
}

export function sinceForRange(range: string, historyDays: number): Date {
  const requested = range === '24h' ? 1 : range === '7d' ? 7 : range === '30d' ? 30 : range === '90d' ? 90 : range === '365d' ? 365 : 30;
  const days = Math.min(requested, historyDays);
  return new Date(Date.now() - days * 86_400_000);
}
