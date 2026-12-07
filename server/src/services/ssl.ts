import tls from 'node:tls';
import net from 'node:net';
import type { AppContext } from '../context.js';
import type { Website } from '../types/models.js';
import { pinnedLookup, resolveHostForCheck } from '../lib/http-check.js';
import { notifyAccount } from './notifications.js';
import { logger } from '../lib/logger.js';

const EXPIRY_THRESHOLDS = [30, 14, 7, 3, 1];
const TLS_TIMEOUT_MS = 10_000;

interface TlsInfo {
  expiresAt: Date | null;
  authorized: boolean;
  authorizationError: string | null;
}

function inspectCertificate(hostname: string, port: number, address: { address: string; family: number }): Promise<TlsInfo> {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({
      host: hostname,
      port,
      servername: net.isIP(hostname) ? undefined : hostname,
      rejectUnauthorized: false, // we inspect the certificate even when it is invalid
      lookup: pinnedLookup(address) as never,
      timeout: TLS_TIMEOUT_MS,
    });
    const finish = (fn: () => void) => {
      clearTimeout(timer);
      socket.destroy();
      fn();
    };
    const timer = setTimeout(() => finish(() => reject(new Error('TLS connection timed out'))), TLS_TIMEOUT_MS + 2_000);
    socket.once('secureConnect', () => {
      const cert = socket.getPeerCertificate();
      finish(() =>
        resolve({
          expiresAt: cert?.valid_to ? new Date(cert.valid_to) : null,
          authorized: socket.authorized,
          authorizationError: socket.authorizationError ? String(socket.authorizationError) : null,
        }),
      );
    });
    socket.once('error', (error) => finish(() => reject(error)));
  });
}

function daysUntil(date: Date | null): number | null {
  if (!date || Number.isNaN(date.getTime())) return null;
  return Math.floor((date.getTime() - Date.now()) / 86_400_000);
}

export interface SslCheckOutcome {
  websiteId: string;
  valid: boolean;
  expiresAt: Date | null;
  daysLeft: number | null;
  error: string | null;
}

export async function runSslCheck(ctx: AppContext, websiteId: string): Promise<SslCheckOutcome | null> {
  const { db, cfg } = ctx;
  const website = await db.one<Website>('select * from websites where id = $1', [websiteId]);
  if (!website) return null;
  const url = new URL(website.url);
  if (url.protocol !== 'https:') {
    await db.query(
      `update websites set ssl_checked_at = now(), ssl_valid = null, ssl_error = 'Website is not served over HTTPS'
       where id = $1`,
      [websiteId],
    );
    return { websiteId, valid: false, expiresAt: null, daysLeft: null, error: 'Website is not served over HTTPS' };
  }

  const port = url.port ? Number(url.port) : 443;
  const checkedAt = new Date();
  try {
    const addresses = await resolveHostForCheck(url.hostname, cfg.allowPrivateTargets);
    const info = await inspectCertificate(url.hostname, port, addresses[0]);
    const daysLeft = daysUntil(info.expiresAt);
    const valid = info.authorized && (daysLeft === null || daysLeft >= 0);
    const error = info.authorized ? null : (info.authorizationError ?? 'Certificate could not be verified');

    await db.query(
      `insert into ssl_checks (website_id, account_id, valid, expires_at, days_left, error, checked_at)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [websiteId, website.account_id, valid, info.expiresAt, daysLeft, error, checkedAt],
    );
    await db.query(
      `update websites set ssl_valid = $2, ssl_expires_at = $3, ssl_checked_at = $4, ssl_error = $5 where id = $1`,
      [websiteId, valid, info.expiresAt, checkedAt, error],
    );

    const manageUrl = `${cfg.appUrl}/websites/${website.id}`;
    if (!info.authorized) {
      await notifyAccount(ctx, {
        accountId: website.account_id,
        websiteId: website.id,
        type: 'SSL_INVALID',
        subject: `SSL certificate problem on ${website.name}`,
        body: [
          `The SSL certificate for ${website.name} (${website.url}) could not be verified.`,
          '',
          `Reason: ${error}`,
          `Certificate expires: ${info.expiresAt ? info.expiresAt.toISOString().slice(0, 10) : 'unknown'}`,
          `Checked: ${checkedAt.toISOString()}`,
          '',
          'Clients may see browser security warnings until this is fixed.',
          `Manage: ${manageUrl}`,
        ].join('\n'),
        dedupeSuffix: `invalid:${checkedAt.toISOString().slice(0, 10)}`,
      });
    } else if (daysLeft !== null) {
      if (daysLeft < 0) {
        await notifyAccount(ctx, {
          accountId: website.account_id,
          websiteId: website.id,
          type: 'SSL_EXPIRING',
          subject: `SSL certificate EXPIRED on ${website.name}`,
          body: [
            `The SSL certificate for ${website.name} (${website.url}) has expired.`,
            '',
            `Expired: ${info.expiresAt?.toISOString().slice(0, 10)}`,
            'Visitors will see security warnings. Renew it immediately.',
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
            type: 'SSL_EXPIRING',
            subject: `SSL certificate for ${website.name} expires in ${daysLeft} day${daysLeft === 1 ? '' : 's'}`,
            body: [
              `The SSL certificate for ${website.name} (${website.url}) expires soon.`,
              '',
              `Expires: ${info.expiresAt?.toISOString().slice(0, 10)} (${daysLeft} days left)`,
              'Renew or reinstall the certificate before it expires to avoid browser warnings.',
              `Manage: ${manageUrl}`,
            ].join('\n'),
            dedupeSuffix: `expiry:${threshold}`,
          });
        }
      }
    }

    return { websiteId, valid, expiresAt: info.expiresAt, daysLeft, error };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await db.query('update websites set ssl_checked_at = $2, ssl_error = $3 where id = $1', [
      websiteId,
      checkedAt,
      message.slice(0, 500),
    ]);
    logger.warn('SSL check failed', { websiteId, error: message });
    return { websiteId, valid: false, expiresAt: null, daysLeft: null, error: message };
  }
}
