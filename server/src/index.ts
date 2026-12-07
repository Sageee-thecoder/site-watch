import { config } from './config.js';
import { closeDb, getDb } from './db/index.js';
import { migrate } from './db/migrate.js';
import { createMailer } from './services/email.js';
import { createApp } from './app.js';
import { startWorker } from './services/worker.js';
import { startScheduler } from './services/scheduler.js';
import { logger } from './lib/logger.js';
import type { AppContext } from './context.js';

const db = await getDb();
if (config.autoMigrate) await migrate(db);
const mailer = createMailer(config, config.dataDir);
const ctx: AppContext = { db, cfg: config, mailer };

const app = createApp(ctx);
const server = app.listen(config.port, () => {
  logger.info('SiteWatch API listening', { port: config.port, env: config.env, database: db.dialect });
});

const scheduler = config.enableEmbeddedWorker ? startScheduler(ctx) : null;
const worker = config.enableEmbeddedWorker ? startWorker(ctx) : null;
if (config.enableEmbeddedWorker) logger.info('embedded monitoring worker started');

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info('shutting down', { signal });
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await scheduler?.stop();
  await worker?.stop();
  await closeDb();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
