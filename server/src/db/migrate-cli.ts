import { getDb, closeDb } from './index.js';
import { migrate } from './migrate.js';
import { logger } from '../lib/logger.js';

const db = await getDb();
const ran = await migrate(db);
logger.info('migrations complete', { applied: ran.length });
await closeDb();
