import { Router } from 'express';
import { z } from 'zod';
import { authOf, ctxOf } from '../types/request.js';
import { ah } from '../lib/async-handler.js';
import { validate } from '../lib/validation.js';
import { requireRole } from '../middleware/auth.js';
import { AppError, ConflictError } from '../lib/errors.js';
import { getEntitlements, websiteUsage, entitlementsFromPlan } from '../services/entitlements.js';
import { billingConfigured, getStripe, priceForPlan } from '../services/stripe.js';
import { audit } from '../services/audit.js';
import { rateLimit } from '../lib/rate-limit.js';
import type { Plan } from '../types/models.js';

export function billingRouter(): Router {
  const router = Router();

  router.get(
    '/',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const [plans, invoices, used] = await Promise.all([
        ctx.db.query<Plan>('select * from plans order by sort_order'),
        ctx.db.query<{
          id: string;
          number: string | null;
          amount_cents: number;
          currency: string;
          status: string;
          period_start: Date | null;
          period_end: Date | null;
          hosted_invoice_url: string | null;
          invoice_pdf_url: string | null;
          created_at: Date;
        }>('select * from invoices where account_id = $1 order by created_at desc limit 50', [auth.account.id]),
        websiteUsage(ctx.db, auth.account.id),
      ]);
      const entitlements = await getEntitlements(ctx.db, auth.account.plan_id);
      const configuredPlans = plans.rows
        .filter((plan) => Number(plan.price_cents) > 0 && priceForPlan(ctx.cfg, plan.id))
        .map((plan) => plan.id);
      res.json({
        plan: { id: entitlements.planId, name: entitlements.planName, priceCents: entitlements.priceCents },
        subscription: {
          status: auth.account.subscription_status,
          currentPeriodEnd: auth.account.current_period_end,
          cancelAtPeriodEnd: auth.account.cancel_at_period_end,
          managedByStripe: Boolean(auth.account.stripe_subscription_id),
        },
        usage: { websites: used, maxWebsites: entitlements.maxWebsites },
        plans: plans.rows.map((plan) => {
          const ent = entitlementsFromPlan(plan);
          return {
            id: plan.id,
            name: plan.name,
            priceCents: Number(plan.price_cents),
            maxWebsites: ent.maxWebsites,
            minIntervalMinutes: ent.minIntervalMinutes,
            historyDays: ent.historyDays,
            features: {
              clients: ent.clients,
              statusPages: ent.statusPages,
              pdfReports: ent.pdfReports,
              whiteLabel: ent.whiteLabel,
              customBranding: ent.customBranding,
              advancedNotifications: ent.advancedNotifications,
            },
          };
        }),
        invoices: invoices.rows.map((invoice) => ({
          id: invoice.id,
          number: invoice.number,
          amountCents: Number(invoice.amount_cents),
          currency: invoice.currency,
          status: invoice.status,
          periodStart: invoice.period_start,
          periodEnd: invoice.period_end,
          hostedInvoiceUrl: invoice.hosted_invoice_url,
          invoicePdfUrl: invoice.invoice_pdf_url,
          createdAt: invoice.created_at,
        })),
        billingConfigured: billingConfigured(ctx.cfg),
        configuredPlans,
      });
    }),
  );

  router.post(
    '/checkout',
    requireRole('owner'),
    rateLimit({ windowMs: 60_000, max: 10, keyPrefix: 'billing-checkout' }),
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const input = validate(z.object({ planId: z.string().min(1) }), req.body);
      const plan = await ctx.db.one<Plan>('select * from plans where id = $1', [input.planId]);
      if (!plan || Number(plan.price_cents) <= 0) throw new ConflictError('Choose a paid plan to upgrade');
      if (plan.id === auth.account.plan_id) throw new ConflictError('You are already on this plan');
      const stripe = getStripe(ctx.cfg);
      const price = priceForPlan(ctx.cfg, plan.id);
      if (!stripe || !price) {
        throw new AppError(503, 'BILLING_NOT_CONFIGURED', 'Billing is not configured on this deployment. Please contact support.');
      }

      let customerId = auth.account.stripe_customer_id;
      if (!customerId) {
        const customer = await stripe.customers.create({
          email: auth.user.email,
          name: auth.account.name,
          metadata: { accountId: auth.account.id },
        });
        customerId = customer.id;
        await ctx.db.query('update accounts set stripe_customer_id = $2, updated_at = now() where id = $1', [
          auth.account.id,
          customerId,
        ]);
      }

      const session = await stripe.checkout.sessions.create({
        mode: 'subscription',
        customer: customerId,
        line_items: [{ price, quantity: 1 }],
        success_url: `${ctx.cfg.appUrl}/billing?checkout=success`,
        cancel_url: `${ctx.cfg.appUrl}/billing?checkout=canceled`,
        client_reference_id: auth.account.id,
        subscription_data: { metadata: { accountId: auth.account.id } },
        metadata: { accountId: auth.account.id, planId: plan.id },
      });
      if (!session.url) throw new AppError(502, 'BILLING_ERROR', 'Could not start checkout. Please try again.');
      res.json({ url: session.url });
    }),
  );

  router.post(
    '/portal',
    requireRole('owner'),
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const stripe = getStripe(ctx.cfg);
      if (!stripe) throw new AppError(503, 'BILLING_NOT_CONFIGURED', 'Billing is not configured on this deployment.');
      if (!auth.account.stripe_customer_id) throw new ConflictError('No billing account exists yet');
      const session = await stripe.billingPortal.sessions.create({
        customer: auth.account.stripe_customer_id,
        return_url: `${ctx.cfg.appUrl}/billing`,
      });
      res.json({ url: session.url });
    }),
  );

  router.post(
    '/cancel',
    requireRole('owner'),
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      if (auth.account.plan_id === 'free') throw new ConflictError('You are already on the Free plan');

      const stripe = getStripe(ctx.cfg);
      if (stripe && auth.account.stripe_subscription_id) {
        const subscription = await stripe.subscriptions.update(auth.account.stripe_subscription_id, {
          cancel_at_period_end: true,
        });
        await ctx.db.query(
          'update accounts set cancel_at_period_end = true, subscription_status = $2, updated_at = now() where id = $1',
          [auth.account.id, subscription.status],
        );
        await audit(ctx.db, {
          accountId: auth.account.id,
          userId: auth.user.id,
          action: 'billing.cancel_at_period_end',
          targetType: 'subscription',
          targetId: auth.account.stripe_subscription_id,
          ip: req.ip,
        });
        res.json({ cancelAtPeriodEnd: true });
        return;
      }

      // No payment provider is attached (self-hosted / manually granted plan):
      // downgrade to Free. Upgrades always require a real payment.
      await ctx.db.query(
        `update accounts set plan_id = 'free', subscription_status = 'canceled', stripe_subscription_id = null,
           current_period_end = null, cancel_at_period_end = false, updated_at = now() where id = $1`,
        [auth.account.id],
      );
      await audit(ctx.db, {
        accountId: auth.account.id,
        userId: auth.user.id,
        action: 'billing.downgraded_to_free',
        targetType: 'account',
        targetId: auth.account.id,
        ip: req.ip,
      });
      res.json({ downgraded: true });
    }),
  );

  return router;
}
