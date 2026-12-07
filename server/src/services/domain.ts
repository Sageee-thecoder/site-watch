import { getDomain } from 'tldts';
import net from 'node:net';
import type { AppContext } from '../context.js';
import type { Website } from '../types/models.js';
import { notifyAccount } from './notifications.js';
import { logger } from '../lib/logger.js';

const EXPIRY_THRESHOLDS = [30, 14, 7, 1];
const RDAP_TIMEOUT_MS = 15_000;

interface RdapResponse {
  events?: Array<{ action?: string; eventAction?: string; eventDate?: string }>;
  entities?: Array<{ roles?: string[]; vcardArray?: unknown }>;
}

export interface DomainCheckOutcome {
  websiteId: string;
  expiresAt: Date | null;
  error: string | null;
}

export async function runDomainCheck(ctx: AppContext, websiteId: string): Promise<DomainCheckOutcome | null> {
  const { db, cfg } = ctx;
  const website = await db.one<Website>('select * from websites where id = $1', [websiteId]);
  if (!website) return null;
  if (website.domain_source === 'manual') {
    // Manual expiry dates are authoritative; automated lookups never overwrite them.
    return { websiteId, expiresAt: website.domain_expires_at, error: null };
  }

  const hostname = new URL(website.url).hostname;
  const checkedAt = new Date();
  if (net.isIP(hostname)) {
    await db.query('update websites set domain_checked_at = $2, domain_error = $3 where id = $1', [
      websiteId,
      checkedAt,
      'Domain expiry is not available for IP addresses',
    ]);
    return { websiteId, expiresAt: null, error: 'Domain expiry is not available for IP addresses' };
  }
  const domain = getDomain(hostname) ?? hostname;

  try {
    const response = await fetch(`https://rdap.org/domain/${encodeURIComponent(domain)}`, {
      redirect: 'follow',
      headers: { accept: 'application/rdap+json', 'user-agent': 'SiteWatch/1.0 domain-monitor' },
      signal: AbortSignal.timeout(RDAP_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`RDAP lookup failed (HTTP ${response.status})`);
    const data = (await response.json()) as RdapResponse;
    const expiration = data.events?.find((event) => (event.action ?? event.eventAction) === 'expiration')?.eventDate;
    if (!expiration) throw new Error('Registry did not publish an expiration date');
    const expiresAt = new Date(expiration);
    if (Number.isNaN(expiresAt.getTime())) throw new Error('Registry returned an invalid expiration date');

    await db.query(
      `update websites set domain_expires_at = $2, domain_source = 'rdap', domain_checked_at = $3, domain_error = null
       where id = $1`,
      [websiteId, expiresAt, checkedAt],
    );

    const daysLeft = Math.floor((expiresAt.getTime() - Date.now()) / 86_400_000);
    const manageUrl = `${cfg.appUrl}/websites/${website.id}`;
    if (daysLeft < 0) {
      await notifyAccount(ctx, {
        accountId: website.account_id,
        websiteId: website.id,
        type: 'DOMAIN_EXPIRING',
        subject: `Domain for ${website.name} has EXPIRED`,
        body: [
          `The domain ${domain} used by ${website.name} expired on ${expiresAt.toISOString().slice(0, 10)}.`,
          '',
          'Renew it with your registrar immediately to avoid losing the domain.',
          `Manage: ${manageUrl}`,
        ].join('\n'),
        dedupeSuffix: `expired:${checkedAt.toISOString().slice(0, 10)}`,
      });
    } else {
      for (const threshold of EXPIRY_THRESHOLDS) {
        if (daysLeft > threshold) continue;
        await notifyAccount(ctx, {
          accountId: website.account_id,
          websiteId: website.id,
          type: 'DOMAIN_EXPIRING',
          subject: `Domain for ${website.name} expires in ${daysLeft} day${daysLeft === 1 ? '' : 's'}`,
          body: [
            `The domain ${domain} used by ${website.name} (${website.url}) expires soon.`,
            '',
            `Expires: ${expiresAt.toISOString().slice(0, 10)} (${daysLeft} days left)`,
            'Renew it with your registrar to keep the site online.',
            `Manage: ${manageUrl}`,
          ].join('\n'),
          dedupeSuffix: `expiry:${threshold}`,
        });
      }
    }

    return { websiteId, expiresAt, error: null };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await db.query('update websites set domain_checked_at = $2, domain_error = $3 where id = $1', [
      websiteId,
      checkedAt,
      message.slice(0, 500),
    ]);
    logger.warn('domain check failed', { websiteId, domain, error: message });
    return { websiteId, expiresAt: website.domain_expires_at, error: message };
  }
}
