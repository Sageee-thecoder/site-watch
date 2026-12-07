import type { AppContext } from '../context.js';
import { enqueue, requeueStalledJobs } from './queue.js';
import { logger } from '../lib/logger.js';

export interface SchedulerHandle {
  stop(): Promise<void>;
}

/**
 * Enqueues checks for due websites. Safe to run alongside multiple workers:
 * jobs are deduped per website while pending, and website.next_check_at is
 * advanced atomically when a batch is claimed.
 */
export function startScheduler(ctx: AppContext, options: { tickMs?: number } = {}): SchedulerHandle {
  const tickMs = options.tickMs ?? 20_000;
  let stopped = false;
  let ticking = false;

  async function tick(): Promise<void> {
    if (stopped || ticking) return;
    ticking = true;
    try {
      await requeueStalledJobs(ctx.db);
      const claimed = await ctx.db.query<{ id: string }>(
        `update websites
         set next_check_at = now() + make_interval(mins => interval_minutes), updated_at = now()
         where id in (
           select id from websites
           where enabled = true and next_check_at <= now()
           order by next_check_at asc
           limit 50
         )
         returning id`,
      );
      for (const row of claimed.rows) {
        await enqueue(ctx.db, 'check:http', { websiteId: row.id }, { dedupeKey: `check:http:${row.id}`, maxAttempts: 3 });
      }

      const today = new Date().toISOString().slice(0, 10);
      await enqueue(ctx.db, 'maintenance:retention', {}, {
        dedupeKey: `maintenance:retention:${today}`,
        dedupeOnce: true,
        maxAttempts: 2,
      });
    } catch (error) {
      logger.error('scheduler tick failed', { error: String(error) });
    } finally {
      ticking = false;
    }
  }

  const timer = setInterval(() => void tick(), tickMs);
  void tick();

  return {
    async stop() {
      stopped = true;
      clearInterval(timer);
    },
  };
}
