import nodemailer, { type Transporter } from 'nodemailer';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { logger } from '../lib/logger.js';
import type { config as AppConfig } from '../config.js';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface Mailer {
  kind: 'smtp' | 'outbox' | 'memory';
  send(message: MailMessage): Promise<void>;
}

export interface CapturedEmail extends MailMessage {
  sentAt: Date;
}

const memoryOutbox: CapturedEmail[] = [];

export function getTestOutbox(): CapturedEmail[] {
  return memoryOutbox;
}

export function clearTestOutbox(): void {
  memoryOutbox.length = 0;
}

export function renderEmail(options: {
  title: string;
  intro: string;
  lines?: string[];
  cta?: { label: string; url: string };
  footnote?: string;
}): { text: string; html: string } {
  const lines = options.lines ?? [];
  const text = [
    options.title,
    '',
    options.intro,
    ...(lines.length ? ['', ...lines] : []),
    ...(options.cta ? ['', `${options.cta.label}: ${options.cta.url}`] : []),
    '',
    options.footnote ?? 'You are receiving this because of your SiteWatch notification settings.',
    'Manage notifications: SiteWatch → Notifications',
    '',
    '— SiteWatch',
  ].join('\n');

  const html = `<!doctype html>
<html><body style="margin:0;padding:0;background:#f5f6f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111827">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px">
    <tr><td align="center">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden">
        <tr><td style="padding:20px 28px;border-bottom:1px solid #e5e7eb">
          <span style="font-size:16px;font-weight:700;letter-spacing:-0.02em;color:#065f46">● SiteWatch</span>
        </td></tr>
        <tr><td style="padding:28px">
          <h1 style="margin:0 0 12px;font-size:20px;line-height:1.3;letter-spacing:-0.02em">${escapeHtml(options.title)}</h1>
          <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#374151">${escapeHtml(options.intro)}</p>
          ${lines
            .map(
              (line) =>
                `<p style="margin:0 0 8px;font-size:14px;line-height:1.6;color:#374151">${escapeHtml(line)}</p>`,
            )
            .join('')}
          ${
            options.cta
              ? `<p style="margin:24px 0"><a href="${escapeHtml(options.cta.url)}" style="display:inline-block;background:#047857;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;padding:10px 18px;border-radius:8px">${escapeHtml(options.cta.label)}</a></p>
                 <p style="margin:0;font-size:12px;color:#6b7280;word-break:break-all">${escapeHtml(options.cta.url)}</p>`
              : ''
          }
        </td></tr>
        <tr><td style="padding:16px 28px;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280;line-height:1.5">
          ${escapeHtml(options.footnote ?? 'You are receiving this because of your SiteWatch notification settings.')}<br/>
          Manage notifications in SiteWatch → Notifications.
        </td></tr>
      </table>
      <p style="font-size:11px;color:#9ca3af;margin:16px 0 0">SiteWatch · website monitoring for web professionals</p>
    </td></tr>
  </table>
</body></html>`;
  return { text, html };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function createMailer(cfg: typeof AppConfig, dataDir: string): Mailer {
  if (cfg.isTest) {
    return {
      kind: 'memory',
      async send(message) {
        memoryOutbox.push({ ...message, sentAt: new Date() });
      },
    };
  }

  if (cfg.smtp.host) {
    const transport: Transporter = nodemailer.createTransport({
      host: cfg.smtp.host,
      port: cfg.smtp.port,
      secure: cfg.smtp.secure,
      auth: cfg.smtp.user ? { user: cfg.smtp.user, pass: cfg.smtp.pass } : undefined,
    });
    return {
      kind: 'smtp',
      async send(message) {
        await transport.sendMail({
          from: cfg.mailFrom,
          to: message.to,
          subject: message.subject,
          text: message.text,
          html: message.html,
        });
      },
    };
  }

  const outboxDir = path.join(dataDir, 'outbox');
  return {
    kind: 'outbox',
    async send(message) {
      await mkdir(outboxDir, { recursive: true });
      const file = path.join(outboxDir, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.txt`);
      const content = [
        `To: ${message.to}`,
        `From: ${cfg.mailFrom}`,
        `Subject: ${message.subject}`,
        `Date: ${new Date().toUTCString()}`,
        '',
        message.text,
      ].join('\n');
      await writeFile(file, content, 'utf8');
      logger.info('email written to dev outbox', {
        to: message.to,
        subject: message.subject,
        file,
        preview: message.text.split('\n').slice(0, 8).join(' | '),
      });
    },
  };
}
