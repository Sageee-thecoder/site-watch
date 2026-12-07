import type { Db } from './db/index.js';
import type { Mailer } from './services/email.js';
import type { config as AppConfig } from './config.js';

export interface AppContext {
  db: Db;
  cfg: typeof AppConfig;
  mailer: Mailer;
}
