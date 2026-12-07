import type { Db } from '../db/index.js';
import type { Plan } from '../types/models.js';
import { LimitError } from '../lib/errors.js';

export interface Entitlements {
  planId: string;
  planName: string;
  priceCents: number;
  maxWebsites: number;
  minIntervalMinutes: number;
  historyDays: number;
  clients: boolean;
  statusPages: boolean;
  pdfReports: boolean;
  whiteLabel: boolean;
  customBranding: boolean;
  advancedNotifications: boolean;
}

export function entitlementsFromPlan(plan: Plan): Entitlements {
  return {
    planId: plan.id,
    planName: plan.name,
    priceCents: Number(plan.price_cents),
    maxWebsites: Number(plan.max_websites),
    minIntervalMinutes: Number(plan.min_interval_minutes),
    historyDays: Number(plan.history_days),
    clients: plan.features.clients === true,
    statusPages: plan.features.statusPages === true,
    pdfReports: plan.features.pdfReports === true,
    whiteLabel: plan.features.whiteLabel === true,
    customBranding: plan.features.customBranding === true,
    advancedNotifications: plan.features.advancedNotifications === true,
  };
}

export async function getPlan(db: Db, planId: string): Promise<Plan> {
  const plan = await db.one<Plan>('select * from plans where id = $1', [planId]);
  if (!plan) throw new Error(`Plan ${planId} is missing from the database`);
  return plan;
}

export async function getEntitlements(db: Db, planId: string): Promise<Entitlements> {
  return entitlementsFromPlan(await getPlan(db, planId));
}

export async function websiteUsage(db: Db, accountId: string): Promise<number> {
  const row = await db.one<{ count: string | number }>('select count(*) as count from websites where account_id = $1', [
    accountId,
  ]);
  return Number(row?.count ?? 0);
}

export async function assertWebsiteQuota(db: Db, accountId: string, plan: Plan): Promise<void> {
  const ent = entitlementsFromPlan(plan);
  const used = await websiteUsage(db, accountId);
  if (used >= ent.maxWebsites) {
    throw new LimitError(
      `Your ${plan.name} plan includes ${ent.maxWebsites} monitored websites. Upgrade to add more.`,
    );
  }
}

export function assertIntervalAllowed(plan: Plan, intervalMinutes: number): void {
  const ent = entitlementsFromPlan(plan);
  if (intervalMinutes < ent.minIntervalMinutes) {
    throw new LimitError(
      `Your ${plan.name} plan allows a minimum check interval of ${ent.minIntervalMinutes} minutes.`,
      'PLAN_INTERVAL_LIMIT',
    );
  }
}

export function requireFeature(ent: Entitlements, feature: keyof Entitlements, label: string): void {
  if (ent[feature] !== true) {
    throw new LimitError(`${label} is not included in your ${ent.planName} plan. Upgrade to use it.`, 'FEATURE_NOT_INCLUDED');
  }
}
