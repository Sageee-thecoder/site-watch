import type { AppContext } from '../context.js';
import type { Job } from '../types/models.js';
import { claimJob, completeJob, failJob } from './queue.js';
import { runHttpCheck } from './monitor.js';
import { runSslCheck } from './ssl.js';
import { runDomainCheck } from './domain.js';
import { markNotificationFailed, sendNotificationEmail } from './notifications.js';
import { generateReport } from './reports.js';
import { runRetention } from './maintenance.js';
import { logger } from '../lib/logger.js';

export interface WorkerHandle {
  stop(): Promise<void>;
}

async function handleJob(ctx: AppContext, job: Job): Promise<void> {
  const payload = job.payload as Record<string, unknown>;
  switch (job.type) {
    case 'check:http':
      await runHttpCheck(ctx, String(payload.websiteId));
      break;
    case 'check:ssl':
      await runSslCheck(ctx, String(payload.websiteId));
      break;
    case 'check:domain':
      await runDomainCheck(ctx, String(payload.websiteId));
      break;
    case 'notify:email': {
      const notificationId = String(payload.notificationId);
      try {
        await sendNotificationEmail(ctx, notificationId);
      } catch (error) {
        if (job.attempts >= job.max_attempts) await markNotificationFailed(ctx, notificationId);
        throw error;
      }
      break;
    }
    case 'report:generate':
      await generateReport(ctx, String(payload.reportId));
      break;
    case 'maintenance:retention':
      await runRetention(ctx.db);
      break;
    default:
      throw new Error(`Unknown job type: ${job.type}`);
  }
}

export function startWorker(
  ctx: AppContext,
  options: { concurrency?: number; pollMs?: number; workerId?: string } = {},
): WorkerHandle {
  const concurrency = options.concurrency ?? ctx.cfg.workerConcurrency;
  const pollMs = options.pollMs ?? ctx.cfg.workerPollMs;
  const workerId = options.workerId ?? `worker-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  let stopped = false;
  const active = new Set<Promise<void>>();

  async function tick(): Promise<void> {
    if (stopped) return;
    try {
      while (!stopped && active.size < concurrency) {
        const job = await claimJob(ctx.db, workerId);
        if (!job) break;
        const task = (async () => {
          try {
            await handleJob(ctx, job);
            await completeJob(ctx.db, job.id);
            logger.info('job completed', { type: job.type, jobId: job.id });
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            await failJob(ctx.db, job.id, message);
            logger.error('job failed', { type: job.type, jobId: job.id, attempts: job.attempts, error: message });
          }
        })().finally(() => active.delete(task));
        active.add(task);
      }
    } catch (error) {
      logger.error('worker tick failed', { error: String(error) });
    }
  }

  const timer = setInterval(() => {
    if (active.size < concurrency) void tick();
  }, pollMs);
  void tick();

  return {
    async stop() {
      stopped = true;
      clearInterval(timer);
      await Promise.allSettled([...active]);
    },
  };
}
