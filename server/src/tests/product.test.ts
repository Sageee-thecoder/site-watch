import './test-env.js';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { registerUser, setPlan, setupTestApp, type TestApp } from './helpers.js';
import { generateReport } from '../services/reports.js';
import { notifyAccount } from '../services/notifications.js';
import { runRetention } from '../services/maintenance.js';

describe('product flows: dashboard, incidents, notifications, reports', () => {
  let app: TestApp;
  before(async () => {
    app = await setupTestApp();
  });
  after(async () => {
    await app.close();
  });

  it('aggregates a real dashboard from monitoring data', async () => {
    const { client, account } = await registerUser(app.baseUrl);
    await setPlan(app.db, account.id, 'professional');
    const website = await client.post('/api/websites', { name: 'Dashboard Site', url: 'http://93.184.216.70' });
    const websiteId = website.body.website.id;
    const bucket = new Date(Date.now() - 3_600_000);
    await app.db.query(
      `insert into check_rollups (website_id, account_id, bucket_start, checks, failures, avg_response_ms, max_response_ms)
       values ($1,$2,$3,10,1,120,300)`,
      [websiteId, account.id, bucket],
    );
    const incidentId = crypto.randomUUID();
    await app.db.query(
      `insert into incidents (id, account_id, website_id, status, error, started_at)
       values ($1,$2,$3,'open','Connection refused', now() - interval '2 hours')`,
      [incidentId, account.id, websiteId],
    );
    await app.db.query(
      `update websites set last_status = 'down', ssl_expires_at = now() + interval '10 days',
         domain_expires_at = now() + interval '5 days' where id = $1`,
      [websiteId],
    );

    const dashboard = await client.get('/api/dashboard');
    assert.equal(dashboard.status, 200);
    assert.equal(dashboard.body.stats.websites, 1);
    assert.equal(dashboard.body.stats.down, 1);
    assert.equal(dashboard.body.stats.uptime30d, 90);
    assert.equal(dashboard.body.stats.avgResponseMs24h, 120);
    assert.equal(dashboard.body.recentIncidents.length, 1);
    assert.equal(dashboard.body.expirations.length, 2);
    assert.equal(dashboard.body.expirations[0].kind, 'domain');
    assert.equal(dashboard.body.responseTrend.length, 1);
  });

  it('lists incidents, acknowledges them, and isolates tenants', async () => {
    const a = await registerUser(app.baseUrl, { accountName: 'Incident A' });
    const b = await registerUser(app.baseUrl, { accountName: 'Incident B' });
    const website = await a.client.post('/api/websites', { name: 'A site', url: 'http://93.184.216.71' });
    const incidentId = crypto.randomUUID();
    await app.db.query(
      `insert into incidents (id, account_id, website_id, status, error, started_at, resolved_at, duration_seconds)
       values ($1,$2,$3,'resolved','Timeout', now() - interval '1 hour', now(), 3600)`,
      [incidentId, a.account.id, website.body.website.id],
    );
    const list = await a.client.get('/api/incidents');
    assert.equal(list.status, 200);
    assert.equal(list.body.total, 1);
    const detail = await a.client.get(`/api/incidents/${incidentId}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.incident.websiteName, 'A site');

    const crossTenant = await b.client.post(`/api/incidents/${incidentId}/acknowledge`);
    assert.equal(crossTenant.status, 404);
    const acknowledged = await a.client.post(`/api/incidents/${incidentId}/acknowledge`);
    assert.equal(acknowledged.status, 200);
    const after = await a.client.get(`/api/incidents/${incidentId}`);
    assert.ok(after.body.incident.acknowledgedAt);
  });

  it('creates notifications, respects preferences and supports read state', async () => {
    const { client, account, user } = await registerUser(app.baseUrl);
    const created = await notifyAccount(app.ctx, {
      accountId: account.id,
      type: 'INCIDENT_DOWN',
      subject: 'Down: Example',
      body: 'Example is down',
      dedupeSuffix: 'first',
    });
    assert.equal(created, 1);

    const feed = await client.get('/api/notifications');
    assert.equal(feed.status, 200);
    assert.equal(feed.body.notifications.length, 1);
    assert.equal(feed.body.unreadCount, 1);

    const read = await client.post(`/api/notifications/${feed.body.notifications[0].id}/read`);
    assert.equal(read.status, 204);
    const afterRead = await client.get('/api/notifications');
    assert.equal(afterRead.body.unreadCount, 0);

    const prefs = await client.patch('/api/notifications/preferences', { downtime: false });
    assert.equal(prefs.status, 200);
    assert.equal(prefs.body.preferences.downtime, false);
    const second = await notifyAccount(app.ctx, {
      accountId: account.id,
      type: 'INCIDENT_DOWN',
      subject: 'Down again',
      body: 'Example is down again',
      dedupeSuffix: 'second',
    });
    assert.equal(second, 0);

    const userRow = await app.db.one<{ id: string }>('select id from users where id = $1', [user.id]);
    assert.ok(userRow);
  });

  it('creates, downloads and deletes a PDF report through the API', async () => {
    const { client, account } = await registerUser(app.baseUrl);
    await setPlan(app.db, account.id, 'professional');
    const website = await client.post('/api/websites', { name: 'Report Site', url: 'http://93.184.216.72' });
    await app.db.query(
      `insert into check_rollups (website_id, account_id, bucket_start, checks, failures, avg_response_ms, max_response_ms)
       values ($1,$2, now() - interval '1 hour', 20, 0, 210, 400)`,
      [website.body.website.id, account.id],
    );
    const month = new Date().toISOString().slice(0, 7);
    const requested = await client.post('/api/reports', { month });
    assert.equal(requested.status, 202);
    const reportId = requested.body.report.id;
    await generateReport(app.ctx, reportId);

    const detail = await client.get(`/api/reports/${reportId}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.report.status, 'ready');
    assert.equal(detail.body.report.summary.totals.websites, 1);

    const download = await client.get(`/api/reports/${reportId}/download`);
    assert.equal(download.status, 200);
    assert.match(download.headers.get('content-type') ?? '', /application\/pdf/);
    assert.ok(download.text.startsWith('%PDF'));

    const deleted = await client.delete(`/api/reports/${reportId}`);
    assert.equal(deleted.status, 204);
    assert.equal((await client.get(`/api/reports/${reportId}`)).status, 404);
  });

  it('delivers alerts to extra Agency recipients', async () => {
    const { client, account } = await registerUser(app.baseUrl);
    const blocked = await client.post('/api/notifications/recipients', { email: 'ops@agency.example' });
    assert.equal(blocked.status, 402, blocked.text);

    await setPlan(app.db, account.id, 'agency');
    const added = await client.post('/api/notifications/recipients', { email: 'ops@agency.example', name: 'Ops inbox' });
    assert.equal(added.status, 201);

    const created = await notifyAccount(app.ctx, {
      accountId: account.id,
      type: 'INCIDENT_DOWN',
      subject: 'Down: Recipient test',
      body: 'Recipient test is down',
      dedupeSuffix: 'recipient-test',
    });
    assert.equal(created, 2); // owner + extra recipient

    const rows = await app.db.query<{ email_to: string; user_id: string | null }>(
      "select email_to, user_id from notifications where subject = 'Down: Recipient test'",
    );
    assert.equal(rows.rows.length, 2);
    assert.ok(rows.rows.some((row) => row.email_to === 'ops@agency.example' && row.user_id === null));

    const list = await client.get('/api/notifications/recipients');
    assert.equal(list.body.recipients.length, 1);
    const removed = await client.delete(`/api/notifications/recipients/${added.body.recipient.id}`);
    assert.equal(removed.status, 204);
  });

  it('applies plan-based retention to stored monitoring history', async () => {
    const { client, account } = await registerUser(app.baseUrl);
    const website = await client.post('/api/websites', { name: 'Retention', url: 'http://93.184.216.73' });
    const websiteId = website.body.website.id;
    await app.db.query(
      `insert into checks (website_id, account_id, ok, status_code, response_ms, checked_at)
       values ($1,$2,true,200,100, now() - interval '20 days'), ($1,$2,true,200,90, now())`,
      [websiteId, account.id],
    );
    await runRetention(app.db);
    const remaining = await app.db.query<{ count: string | number }>(
      'select count(*) as count from checks where website_id = $1',
      [websiteId],
    );
    assert.equal(Number(remaining.rows[0].count), 1);
  });
});

