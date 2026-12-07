import type { AppContext } from '../context.js';
import { newId } from '../lib/ids.js';
import { enqueue } from './queue.js';
import { renderEmail } from './email.js';
import type { Notification } from '../types/models.js';
import { logger } from '../lib/logger.js';

type PreferenceKey = 'downtime' | 'recovery' | 'ssl' | 'domain' | 'reports';

const preferenceForType: Record<string, PreferenceKey> = {
  INCIDENT_DOWN: 'downtime',
  INCIDENT_RECOVERED: 'recovery',
  SSL_EXPIRING: 'ssl',
  SSL_INVALID: 'ssl',
  DOMAIN_EXPIRING: 'domain',
  REPORT_READY: 'reports',
};

interface Recipient {
  id: string;
  email: string;
  name: string;
  email_enabled: boolean;
  downtime: boolean;
  recovery: boolean;
  ssl: boolean;
  domain: boolean;
  reports: boolean;
}

export interface NotifyOptions {
  accountId: string;
  type: string;
  subject: string;
  body: string;
  websiteId?: string | null;
  incidentId?: string | null;
  /** Extra discriminator for dedupe, e.g. an SSL threshold or day bucket. */
  dedupeSuffix?: string;
}

interface AlertRecipient {
  id: string;
  email: string;
  name: string | null;
}

/**
 * Creates in-app notifications and queues the matching emails for every
 * recipient who opted in. Dedupe keys make repeated checks idempotent.
 */
export async function notifyAccount(ctx: AppContext, options: NotifyOptions): Promise<number> {
  const { db } = ctx;
  const prefKey = preferenceForType[options.type];
  const recipients = await db.query<Recipient>(
    `select u.id, u.email, u.name,
            coalesce(np.email_enabled, true) as email_enabled,
            coalesce(np.downtime, true) as downtime,
            coalesce(np.recovery, true) as recovery,
            coalesce(np.ssl, true) as ssl,
            coalesce(np.domain, true) as domain,
            coalesce(np.reports, true) as reports
     from users u
     left join notification_preferences np on np.user_id = u.id
     where u.account_id = $1`,
    [options.accountId],
  );

  // Agency plans can add extra alert recipients (e.g. a shared ops inbox or the client).
  const plan = await db.one<{ advanced: boolean }>(
    `select coalesce((p.features->>'advancedNotifications')::boolean, false) as advanced
     from accounts a join plans p on p.id = a.plan_id where a.id = $1`,
    [options.accountId],
  );
  const extraRecipients = plan?.advanced
    ? (await db.query<AlertRecipient>('select id, email, name from alert_recipients where account_id = $1 and active = true', [
        options.accountId,
      ])).rows
    : [];

  // One alert per email address: a workspace user wins over a duplicate extra recipient.
  const targets = new Map<string, { key: string; email: string; userId: string | null }>();
  for (const recipient of recipients.rows) {
    if (!recipient.email_enabled) continue;
    if (prefKey && !recipient[prefKey]) continue;
    targets.set(recipient.email.toLowerCase(), { key: recipient.id, email: recipient.email, userId: recipient.id });
  }
  for (const recipient of extraRecipients) {
    const email = recipient.email.toLowerCase();
    if (!targets.has(email)) targets.set(email, { key: `recipient-${recipient.id}`, email: recipient.email, userId: null });
  }

  let created = 0;
  for (const target of targets.values()) {
    const dedupeKey = [
      options.type,
      options.websiteId ?? 'account',
      options.incidentId ?? '',
      options.dedupeSuffix ?? '',
      target.key,
    ].join(':');

    const notificationId = newId();
    const inserted = await db.one<{ id: string }>(
      `insert into notifications
         (id, account_id, user_id, website_id, incident_id, type, subject, body, email_to, dedupe_key)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       on conflict do nothing
       returning id`,
      [
        notificationId,
        options.accountId,
        target.userId,
        options.websiteId ?? null,
        options.incidentId ?? null,
        options.type,
        options.subject,
        options.body,
        target.email,
        dedupeKey,
      ],
    );
    if (!inserted) continue;
    created += 1;
    await enqueue(ctx.db, 'notify:email', { notificationId }, { dedupeKey: `email:${notificationId}`, maxAttempts: 3 });
  }
  return created;
}

export async function sendNotificationEmail(ctx: AppContext, notificationId: string): Promise<void> {
  const notification = await ctx.db.one<Notification>(
    'select * from notifications where id = $1',
    [notificationId],
  );
  if (!notification || !notification.email_to) return;
  if (notification.status === 'sent') return;

  const [firstLine, ...rest] = notification.body.split('\n');
  const rendered = renderEmail({
    title: notification.subject,
    intro: firstLine ?? notification.subject,
    lines: rest.filter((line) => line.trim().length > 0),
  });

  try {
    await ctx.mailer.send({
      to: notification.email_to,
      subject: notification.subject,
      text: notification.body,
      html: rendered.html,
    });
    await ctx.db.query("update notifications set status = 'sent', sent_at = now(), error = null where id = $1", [
      notificationId,
    ]);
  } catch (error) {
    await ctx.db.query('update notifications set error = $2 where id = $1', [
      notificationId,
      String(error).slice(0, 500),
    ]);
    logger.error('failed to send notification email', { notificationId, error: String(error) });
    throw error;
  }
}

export async function markNotificationFailed(ctx: AppContext, notificationId: string): Promise<void> {
  await ctx.db.query("update notifications set status = 'failed' where id = $1 and status <> 'sent'", [
    notificationId,
  ]);
}
