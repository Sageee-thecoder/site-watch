import { config } from './config.js';
import { closeDb, getDb } from './db/index.js';
import { createMailer } from './services/email.js';
import { startWorker } from './services/worker.js';
import { startScheduler } from './services/scheduler.js';
import { logger } from './lib/logger.js';
import type { AppContext } from './context.js';

if (!config.databaseUrl) {
  logger.error(
    'A separate worker needs DATABASE_URL. The embedded database runs inside the API process: use ENABLE_EMBEDDED_WORKER=true for local development, or configure PostgreSQL for production.',
  );
  process.exit(1);
}

const db = await getDb();
const mailer = createMailer(config, config.dataDir);
const ctx: AppContext = { db, cfg: config, mailer };
const scheduler = startScheduler(ctx);
const worker = startWorker(ctx);
logger.info('SiteWatch monitoring worker started', { concurrency: config.workerConcurrency });

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info('shutting down worker', { signal });
  await scheduler.stop();
  await worker.stop();
  await closeDb();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
