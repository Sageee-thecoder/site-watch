import './test-env.js';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import selfsigned from 'selfsigned';
import { insertWebsite, registerUser, setupTestApp, type TestApp } from './helpers.js';
import { runHttpCheck } from '../services/monitor.js';
import { runSslCheck } from '../services/ssl.js';
import { sendNotificationEmail } from '../services/notifications.js';
import { enqueue } from '../services/queue.js';
import { startWorker } from '../services/worker.js';
import { startScheduler } from '../services/scheduler.js';
import { createReport, generateReport } from '../services/reports.js';
import { getTestOutbox } from '../services/email.js';
import type { Incident, Notification, Report } from '../types/models.js';

async function waitFor(fn: () => Promise<boolean>, timeoutMs = 8000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await fn()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('Timed out waiting for condition');
}

describe('monitoring engine', () => {
  let app: TestApp;
  let target: http.Server;
  let targetPort: number;
  let mode: 'up' | 'down' = 'up';
  let websiteId: string;
  let accountId: string;
  let userId: string;

  before(async () => {
    target = http.createServer((_req, res) => {
      if (mode === 'up') {
        res.writeHead(200, { 'content-type': 'text/plain' });
        res.end('ok');
      } else {
        res.writeHead(500, { 'content-type': 'text/plain' });
        res.end('boom');
      }
    });
    target.listen(0, '127.0.0.1');
    await once(target, 'listening');
    targetPort = (target.address() as { port: number }).port;

    app = await setupTestApp({ allowPrivateTargets: true });
    const registered = await registerUser(app.baseUrl);
    accountId = registered.account.id;
    userId = registered.user.id;
    websiteId = await insertWebsite(app.db, accountId, `http://127.0.0.1:${targetPort}`, {
      name: 'Local site',
      interval: 5,
    });
  });

  after(async () => {
    await app.close();
    await new Promise<void>((resolve) => target.close(() => resolve()));
  });

  it('performs a real HTTP check and records response metrics', async () => {
    mode = 'up';
    const outcome = await runHttpCheck(app.ctx, websiteId);
    assert.equal(outcome?.ok, true);
    assert.equal(outcome?.statusCode, 200);
    assert.ok((outcome?.responseMs ?? -1) >= 0);

    const website = await app.db.one<{ last_status: string; consecutive_failures: number }>(
      'select last_status, consecutive_failures from websites where id = $1',
      [websiteId],
    );
    assert.equal(website?.last_status, 'up');
    assert.equal(Number(website?.consecutive_failures), 0);
    const rollup = await app.db.one<{ checks: number; failures: number }>(
      'select checks, failures from check_rollups where website_id = $1',
      [websiteId],
    );
    assert.equal(Number(rollup?.checks), 1);
    assert.equal(Number(rollup?.failures), 0);
  });

  it('opens an incident after repeated failures, notifies, and resolves on recovery', async () => {
    mode = 'down';
    await runHttpCheck(app.ctx, websiteId); // failure 1: below threshold
    let open = await app.db.query<Incident>("select * from incidents where website_id = $1 and status = 'open'", [websiteId]);
    assert.equal(open.rows.length, 0);

    await runHttpCheck(app.ctx, websiteId); // failure 2: opens incident
    open = await app.db.query<Incident>("select * from incidents where website_id = $1 and status = 'open'", [websiteId]);
    assert.equal(open.rows.length, 1);

    await runHttpCheck(app.ctx, websiteId); // failure 3: no duplicate incident
    const allOpen = await app.db.query("select * from incidents where website_id = $1 and status = 'open'", [websiteId]);
    assert.equal(allOpen.rows.length, 1);

    const downNotifications = await app.db.query<Notification>(
      "select * from notifications where type = 'INCIDENT_DOWN'",
    );
    assert.equal(downNotifications.rows.length, 1);
    assert.equal(downNotifications.rows[0].email_to?.endsWith('@example.com'), true);

    await sendNotificationEmail(app.ctx, downNotifications.rows[0].id);
    assert.ok(getTestOutbox().some((mail) => mail.subject.startsWith('Down: Local site')));
    const sent = await app.db.one<{ status: string }>('select status from notifications where id = $1', [
      downNotifications.rows[0].id,
    ]);
    assert.equal(sent?.status, 'sent');

    mode = 'up';
    const recovery = await runHttpCheck(app.ctx, websiteId);
    assert.equal(recovery?.ok, true);
    assert.ok(recovery?.incidentResolved);
    const resolved = await app.db.one<Incident>('select * from incidents where id = $1', [recovery?.incidentResolved]);
    assert.equal(resolved?.status, 'resolved');
    assert.ok(resolved?.resolved_at);
    assert.ok(Number(resolved?.duration_seconds) >= 0);

    const recoveryNote = await app.db.query<Notification>(
      "select * from notifications where type = 'INCIDENT_RECOVERED'",
    );
    assert.equal(recoveryNote.rows.length, 1);

    const rollup = await app.db.one<{ checks: number; failures: number }>(
      'select checks, failures from check_rollups where website_id = $1',
      [websiteId],
    );
    assert.equal(Number(rollup?.checks), 5);
    assert.equal(Number(rollup?.failures), 3);
  });

  it('processes queued check jobs through the background worker', async () => {
    mode = 'up';
    const before = await app.db.one<{ count: string | number }>('select count(*) as count from checks where website_id = $1', [websiteId]);
    const jobId = await enqueue(app.db, 'check:http', { websiteId }, { dedupeKey: `test:worker:${Date.now()}` });
    assert.ok(jobId);
    const worker = startWorker(app.ctx, { concurrency: 1, pollMs: 20, workerId: 'test-worker' });
    try {
      await waitFor(async () => {
        const job = await app.db.one<{ status: string }>('select status from jobs where id = $1', [jobId]);
        return job?.status === 'done';
      });
    } finally {
      await worker.stop();
    }
    const after = await app.db.one<{ count: string | number }>('select count(*) as count from checks where website_id = $1', [websiteId]);
    assert.equal(Number(after?.count), Number(before?.count) + 1);
  });

  it('schedules due checks automatically and runs them', async () => {
    mode = 'up';
    const before = await app.db.one<{ count: string | number }>('select count(*) as count from checks where website_id = $1', [websiteId]);
    await app.db.query('update websites set next_check_at = now() where id = $1', [websiteId]);
    const scheduler = startScheduler(app.ctx, { tickMs: 20 });
    const worker = startWorker(app.ctx, { concurrency: 1, pollMs: 20, workerId: 'scheduler-test' });
    try {
      await waitFor(async () => {
        const now = await app.db.one<{ count: string | number }>('select count(*) as count from checks where website_id = $1', [websiteId]);
        return Number(now?.count) > Number(before?.count);
      });
    } finally {
      await scheduler.stop();
      await worker.stop();
    }
  });

  it('inspects a real TLS certificate and records its expiry', async () => {
    const pems = await selfsigned.generate([{ name: 'commonName', value: 'localhost' }], { days: 30, keySize: 2048 });
    const secure = https.createServer({ key: pems.private, cert: pems.cert }, (_req, res) => {
      res.writeHead(200);
      res.end('secure');
    });
    secure.listen(0, '127.0.0.1');
    await once(secure, 'listening');
    const port = (secure.address() as { port: number }).port;
    const sslWebsiteId = await insertWebsite(app.db, accountId, `https://127.0.0.1:${port}`, { name: 'Secure site' });
    try {
      const outcome = await runSslCheck(app.ctx, sslWebsiteId);
      assert.ok(outcome, 'SSL outcome');
      assert.equal(outcome?.valid, false); // self-signed is not trusted
      assert.ok(outcome?.expiresAt instanceof Date, `expected cert expiry, got ${JSON.stringify(outcome)}`);
      const record = await app.db.one<{ expires_at: Date | null; valid: boolean }>(
        'select expires_at, valid from ssl_checks where website_id = $1',
        [sslWebsiteId],
      );
      assert.ok(record?.expires_at);
      const website = await app.db.one<{ ssl_error: string | null; ssl_expires_at: Date | null }>(
        'select ssl_error, ssl_expires_at from websites where id = $1',
        [sslWebsiteId],
      );
      assert.ok(website?.ssl_error);
      assert.ok(website?.ssl_expires_at);
    } finally {
      await new Promise<void>((resolve) => secure.close(() => resolve()));
    }
  });

  it('generates a downloadable PDF maintenance report from real data', async () => {
    const month = new Date().toISOString().slice(0, 7);
    const report = await createReport(app.ctx, accountId, null, month);
    await generateReport(app.ctx, report.id);
    const row = await app.db.one<Report>('select * from reports where id = $1', [report.id]);
    assert.equal(row?.status, 'ready');
    assert.ok((row?.file_size ?? 0) > 1000);
    const summary = row?.summary as { totals?: { websites?: number; checks?: number } } | null;
    assert.ok((summary?.totals?.websites ?? 0) >= 2);
    assert.ok((summary?.totals?.checks ?? 0) >= 5);
    assert.ok(row?.file_data, 'PDF bytes stored in the database');
    const pdf = Buffer.from(row.file_data!);
    assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
  });

  it('counts the registered user for notifications', async () => {
    const user = await app.db.one<{ id: string }>('select id from users where id = $1', [userId]);
    assert.ok(user);
  });
});
