import type { Db } from '../db/index.js';
import { newId } from '../lib/ids.js';
import type { Job } from '../types/models.js';

export interface EnqueueOptions {
  runAt?: Date;
  maxAttempts?: number;
  dedupeKey?: string;
  /** When true, dedupe against jobs in any state (useful for once-per-period jobs). */
  dedupeOnce?: boolean;
}

export async function enqueue(
  db: Db,
  type: string,
  payload: Record<string, unknown> = {},
  options: EnqueueOptions = {},
): Promise<string | null> {
  const dedupeKey = options.dedupeKey ?? null;
  if (dedupeKey) {
    const existing = await db.one<{ id: string }>(
      options.dedupeOnce
        ? 'select id from jobs where dedupe_key = $1 limit 1'
        : "select id from jobs where dedupe_key = $1 and status = 'pending'",
      [dedupeKey],
    );
    if (existing) return null;
  }
  const id = newId();
  try {
    await db.query(
      `insert into jobs (id, type, payload, dedupe_key, run_at, max_attempts)
       values ($1, $2, $3::jsonb, $4, $5, $6)`,
      [id, type, JSON.stringify(payload), dedupeKey, options.runAt ?? new Date(), options.maxAttempts ?? 5],
    );
    return id;
  } catch (error) {
    // Unique dedupe violation: another process enqueued it first.
    if (String(error).includes('duplicate key') || String(error).includes('unique')) return null;
    throw error;
  }
}

/** Reclaims jobs whose worker died while holding a lease. */
export async function requeueStalledJobs(db: Db): Promise<number> {
  const result = await db.query(
    `update jobs set status = 'pending', locked_by = null, locked_until = null, updated_at = now()
     where status = 'processing' and locked_until < now()`,
  );
  return result.rowCount;
}

export async function claimJob(db: Db, workerId: string, leaseMs = 300_000): Promise<Job | null> {
  const lockedUntil = new Date(Date.now() + leaseMs);
  const job = await db.one<Job>(
    `update jobs
     set status = 'processing', locked_by = $1, locked_until = $2,
         attempts = attempts + 1, updated_at = now()
     where id = (
       select id from jobs
       where status = 'pending' and run_at <= now()
       order by run_at asc
       limit 1
     ) and status = 'pending'
     returning *`,
    [workerId, lockedUntil],
  );
  return job ?? null;
}

export async function completeJob(db: Db, id: string): Promise<void> {
  await db.query("update jobs set status = 'done', locked_by = null, locked_until = null, updated_at = now() where id = $1", [
    id,
  ]);
}

export async function failJob(db: Db, id: string, error: string): Promise<void> {
  const row = await db.one<{ attempts: number; max_attempts: number }>(
    'select attempts, max_attempts from jobs where id = $1',
    [id],
  );
  if (!row) return;
  const attempts = Number(row.attempts);
  const maxAttempts = Number(row.max_attempts);
  const exhausted = attempts >= maxAttempts;
  const backoffMs = Math.min(3_600_000, 30_000 * 2 ** Math.max(0, attempts - 1));
  await db.query(
    `update jobs set status = $2, last_error = $3, locked_by = null, locked_until = null,
            run_at = $4, updated_at = now()
     where id = $1`,
    [id, exhausted ? 'failed' : 'pending', error.slice(0, 2000), new Date(Date.now() + backoffMs)],
  );
}

export async function pendingJobCount(db: Db): Promise<number> {
  const row = await db.one<{ count: string | number }>("select count(*) as count from jobs where status in ('pending','processing')");
  return Number(row?.count ?? 0);
}
