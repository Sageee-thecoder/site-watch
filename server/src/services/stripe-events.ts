import type Stripe from 'stripe';
import type { AppContext } from '../context.js';
import type { Account } from '../types/models.js';
import { getStripe, planForPrice } from './stripe.js';
import { audit } from './audit.js';
import { newId } from '../lib/ids.js';
import { logger } from '../lib/logger.js';

function periodEnd(subscription: Record<string, unknown>): Date | null {
  const direct = subscription.current_period_end;
  const items = subscription.items as { data?: Array<Record<string, unknown>> } | undefined;
  const fromItem = items?.data?.[0]?.current_period_end;
  const value = direct ?? fromItem;
  return typeof value === 'number' ? new Date(value * 1000) : null;
}

async function findAccount(ctx: AppContext, options: { accountId?: string | null; customerId?: string | null }): Promise<Account | null> {
  if (options.accountId) {
    const byId = await ctx.db.one<Account>('select * from accounts where id = $1', [options.accountId]);
    if (byId) return byId;
  }
  if (options.customerId) {
    return ctx.db.one<Account>('select * from accounts where stripe_customer_id = $1', [options.customerId]);
  }
  return null;
}

async function applySubscription(ctx: AppContext, account: Account, subscription: Record<string, unknown>): Promise<void> {
  const items = subscription.items as { data?: Array<{ price?: { id?: string } }> } | undefined;
  const priceId = items?.data?.[0]?.price?.id;
  const mappedPlan = planForPrice(ctx.cfg, priceId);
  const status = String(subscription.status ?? 'inactive');
  let planChange: string | null = mappedPlan;
  if (status === 'canceled' || status === 'incomplete_expired') planChange = 'free';
  if (!mappedPlan && planChange !== 'free') {
    logger.warn('Stripe subscription price does not map to a plan', { priceId, accountId: account.id });
  }

  await ctx.db.query(
    `update accounts set
       plan_id = case when $2::text is null then plan_id else $2 end,
       subscription_status = $3,
       current_period_end = $4,
       cancel_at_period_end = $5,
       stripe_subscription_id = $6,
       updated_at = now()
     where id = $1`,
    [
      account.id,
      planChange,
      status,
      periodEnd(subscription),
      Boolean(subscription.cancel_at_period_end),
      String(subscription.id ?? '') || null,
    ],
  );
  await audit(ctx.db, {
    accountId: account.id,
    action: 'billing.subscription_synced',
    targetType: 'subscription',
    targetId: String(subscription.id ?? ''),
    metadata: { status, planChange, priceId },
  });
}

export async function handleStripeEvent(ctx: AppContext, event: Stripe.Event): Promise<void> {
  const stripe = getStripe(ctx.cfg);
  const object = event.data.object as unknown as Record<string, any>;

  switch (event.type) {
    case 'checkout.session.completed': {
      const account = await findAccount(ctx, {
        accountId: object.metadata?.accountId ?? object.client_reference_id,
        customerId: typeof object.customer === 'string' ? object.customer : object.customer?.id,
      });
      if (!account) return;
      await ctx.db.query('update accounts set stripe_customer_id = $2 where id = $1', [
        account.id,
        typeof object.customer === 'string' ? object.customer : object.customer?.id,
      ]);
      if (object.subscription && stripe) {
        const subscription = (await stripe.subscriptions.retrieve(String(object.subscription))) as unknown as Record<string, unknown>;
        await applySubscription(ctx, account, subscription);
      }
      return;
    }
    case 'customer.subscription.created':
    case 'customer.subscription.updated': {
      const account = await findAccount(ctx, {
        accountId: object.metadata?.accountId,
        customerId: typeof object.customer === 'string' ? object.customer : object.customer?.id,
      });
      if (!account) return;
      await applySubscription(ctx, account, object);
      return;
    }
    case 'customer.subscription.deleted': {
      const account = await findAccount(ctx, {
        accountId: object.metadata?.accountId,
        customerId: typeof object.customer === 'string' ? object.customer : object.customer?.id,
      });
      if (!account) return;
      await ctx.db.query(
        `update accounts set plan_id = 'free', subscription_status = 'canceled', stripe_subscription_id = null,
           current_period_end = null, cancel_at_period_end = false, updated_at = now() where id = $1`,
        [account.id],
      );
      await audit(ctx.db, {
        accountId: account.id,
        action: 'billing.subscription_deleted',
        targetType: 'subscription',
        targetId: String(object.id ?? ''),
      });
      return;
    }
    case 'invoice.paid':
    case 'invoice.payment_failed': {
      const customerId = typeof object.customer === 'string' ? object.customer : object.customer?.id;
      const account = await findAccount(ctx, { customerId });
      if (!account) return;
      await ctx.db.query(
        `insert into invoices
           (id, account_id, stripe_invoice_id, number, amount_cents, currency, status, period_start, period_end, hosted_invoice_url, invoice_pdf_url)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         on conflict (stripe_invoice_id) do update set
           status = excluded.status,
           amount_cents = excluded.amount_cents,
           hosted_invoice_url = excluded.hosted_invoice_url,
           invoice_pdf_url = excluded.invoice_pdf_url`,
        [
          newId(),
          account.id,
          String(object.id),
          object.number ?? null,
          Number(object.amount_paid ?? object.amount_due ?? 0),
          String(object.currency ?? 'usd'),
          String(object.status ?? (event.type === 'invoice.paid' ? 'paid' : 'open')),
          typeof object.period_start === 'number' ? new Date(object.period_start * 1000) : null,
          typeof object.period_end === 'number' ? new Date(object.period_end * 1000) : null,
          object.hosted_invoice_url ?? null,
          object.invoice_pdf ?? null,
        ],
      );
      if (event.type === 'invoice.payment_failed') {
        await ctx.db.query("update accounts set subscription_status = 'past_due' where id = $1", [account.id]);
      } else {
        await ctx.db.query(
          "update accounts set subscription_status = 'active' where id = $1 and subscription_status = 'past_due'",
          [account.id],
        );
      }
      return;
    }
    default:
      logger.debug('unhandled Stripe event', { type: event.type });
  }
}
