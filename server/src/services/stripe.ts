import Stripe from 'stripe';
import type { Config } from '../config.js';

let client: Stripe | null = null;

export function getStripe(cfg: Config): Stripe | null {
  if (!cfg.stripe.secretKey) return null;
  if (!client) client = new Stripe(cfg.stripe.secretKey);
  return client;
}

export function planForPrice(cfg: Config, priceId: string | null | undefined): string | null {
  if (!priceId) return null;
  if (priceId === cfg.stripe.prices.starter) return 'starter';
  if (priceId === cfg.stripe.prices.professional) return 'professional';
  if (priceId === cfg.stripe.prices.agency) return 'agency';
  return null;
}

export function priceForPlan(cfg: Config, planId: string): string | null {
  if (planId === 'starter') return cfg.stripe.prices.starter ?? null;
  if (planId === 'professional') return cfg.stripe.prices.professional ?? null;
  if (planId === 'agency') return cfg.stripe.prices.agency ?? null;
  return null;
}

export function billingConfigured(cfg: Config): boolean {
  return Boolean(cfg.stripe.secretKey && cfg.stripe.webhookSecret);
}
