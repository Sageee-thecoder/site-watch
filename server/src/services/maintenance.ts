import type { Db } from '../db/index.js';

/**
 * Data retention by plan. Raw checks are short-lived detail; hourly rollups
 * are kept for the plan's history window so reports and uptime stay cheap.
 */
export async function runRetention(db: Db): Promise<void> {
  await db.query("delete from checks where checked_at < now() - interval '14 days'");
  await db.query('delete from check_rollups cr using accounts a, plans p where cr.account_id = a.id and a.plan_id = p.id and cr.bucket_start < now() - make_interval(days => p.history_days)');
  await db.query('delete from ssl_checks sc using accounts a, plans p where sc.account_id = a.id and a.plan_id = p.id and sc.checked_at < now() - make_interval(days => p.history_days)');
  await db.query('delete from notifications where created_at < now() - interval \'180 days\'');
  await db.query("delete from sessions where expires_at < now() - interval '7 days'");
  await db.query("delete from email_tokens where expires_at < now() - interval '30 days'");
  await db.query("delete from jobs where status in ('done','failed') and updated_at < now() - interval '30 days'");
}
