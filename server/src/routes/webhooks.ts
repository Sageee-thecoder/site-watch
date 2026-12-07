import express, { Router } from 'express';
import type Stripe from 'stripe';
import { ctxOf } from '../types/request.js';
import { ah } from '../lib/async-handler.js';
import { getStripe } from '../services/stripe.js';
import { handleStripeEvent } from '../services/stripe-events.js';
import { logger } from '../lib/logger.js';

export function webhooksRouter(): Router {
  const router = Router();

  router.post(
    '/stripe',
    express.raw({ type: 'application/json', limit: '1mb' }),
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const stripe = getStripe(ctx.cfg);
      if (!stripe || !ctx.cfg.stripe.webhookSecret) {
        logger.warn('Stripe webhook received but billing is not configured');
        res.status(503).json({ error: { code: 'BILLING_NOT_CONFIGURED', message: 'Billing is not configured' } });
        return;
      }
      const signature = req.get('stripe-signature');
      if (!signature) {
        res.status(400).json({ error: { code: 'MISSING_SIGNATURE', message: 'Missing Stripe signature' } });
        return;
      }
      let event: Stripe.Event;
      try {
        event = stripe.webhooks.constructEvent(req.body as Buffer, signature, ctx.cfg.stripe.webhookSecret);
      } catch (error) {
        logger.warn('invalid Stripe webhook signature', { error: String(error) });
        res.status(400).json({ error: { code: 'INVALID_SIGNATURE', message: 'Invalid signature' } });
        return;
      }

      // Idempotency: Stripe retries events. Skip events already processed.
      const inserted = await ctx.db.one<{ id: string }>(
        'insert into stripe_events (id, type) values ($1,$2) on conflict (id) do nothing returning id',
        [event.id, event.type],
      );
      if (!inserted) {
        const existing = await ctx.db.one<{ processed_at: Date | null }>(
          'select processed_at from stripe_events where id = $1',
          [event.id],
        );
        if (existing?.processed_at) {
          res.json({ received: true, duplicate: true });
          return;
        }
      }

      try {
        await handleStripeEvent(ctx, event);
        await ctx.db.query('update stripe_events set processed_at = now(), error = null where id = $1', [event.id]);
        res.json({ received: true });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await ctx.db.query('update stripe_events set error = $2 where id = $1', [event.id, message.slice(0, 1000)]);
        logger.error('Stripe webhook processing failed', { eventId: event.id, type: event.type, error: message });
        // Non-2xx tells Stripe to retry.
        res.status(500).json({ error: { code: 'WEBHOOK_FAILED', message: 'Webhook processing failed' } });
      }
    }),
  );

  return router;
}
