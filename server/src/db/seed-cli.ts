import { getDb, closeDb } from './index.js';
import { migrate } from './migrate.js';
import { logger } from '../lib/logger.js';

// Seeds the plan catalogue (idempotent) and reports the current plans.
const db = await getDb();
await migrate(db);
const plans = await db.query<{ id: string; name: string; price_cents: number; max_websites: number }>(
  'select id, name, price_cents, max_websites from plans order by sort_order',
);
for (const plan of plans.rows) {
  logger.info('plan', {
    id: plan.id,
    name: plan.name,
    price: `$${(Number(plan.price_cents) / 100).toFixed(0)}/mo`,
    maxWebsites: Number(plan.max_websites),
  });
}
await closeDb();
