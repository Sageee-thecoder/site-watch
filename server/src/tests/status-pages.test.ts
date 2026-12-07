import './test-env.js';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { registerUser, setPlan, setupTestApp, TestClient, type TestApp } from './helpers.js';

describe('status pages and client-facing data', () => {
  let app: TestApp;
  before(async () => {
    app = await setupTestApp();
  });
  after(async () => {
    await app.close();
  });

  it('requires the Professional plan to create a status page', async () => {
    const { client } = await registerUser(app.baseUrl);
    const blocked = await client.post('/api/status-pages', { title: 'Acme Status', slug: 'acme-status-free' });
    assert.equal(blocked.status, 402);
    assert.equal(blocked.body.error.code, 'FEATURE_NOT_INCLUDED');
  });

  it('serves a public status page with availability and uptime', async () => {
    const { client, account } = await registerUser(app.baseUrl);
    await setPlan(app.db, account.id, 'professional');
    const website = await client.post('/api/websites', { name: 'Acme Site', url: 'http://93.184.216.50' });
    assert.equal(website.status, 201);
    const page = await client.post('/api/status-pages', {
      title: 'Acme Status',
      slug: 'acme-status',
      websiteIds: [website.body.website.id],
    });
    assert.equal(page.status, 201);

    const anonymous = new TestClient(app.baseUrl);
    const publicView = await anonymous.get('/api/public/status/acme-status');
    assert.equal(publicView.status, 200);
    assert.equal(publicView.body.page.title, 'Acme Status');
    assert.equal(publicView.body.websites.length, 1);
    assert.equal(publicView.body.overallStatus, 'operational');
    assert.equal(publicView.body.page.isPublic, true);
    // Never leaks account or client internals.
    assert.equal(publicView.body.account, undefined);
    assert.equal(publicView.body.websites[0].url, undefined);
  });

  it('protects private status pages with a password', async () => {
    const { client, account } = await registerUser(app.baseUrl);
    await setPlan(app.db, account.id, 'professional');
    const created = await client.post('/api/status-pages', {
      title: 'Private Status',
      slug: 'private-status',
      isPublic: false,
      password: 'client-secret-1',
    });
    assert.equal(created.status, 201);
    const anonymous = new TestClient(app.baseUrl);
    const noPassword = await anonymous.get('/api/public/status/private-status');
    assert.equal(noPassword.status, 401);
    assert.equal(noPassword.body.error.code, 'STATUS_PASSWORD_REQUIRED');
    const wrong = await anonymous.get('/api/public/status/private-status', { 'x-status-password': 'nope' });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.body.error.code, 'STATUS_PASSWORD_INVALID');
    const right = await anonymous.get('/api/public/status/private-status', { 'x-status-password': 'client-secret-1' });
    assert.equal(right.status, 200);
  });

  it('rejects associating websites from another tenant', async () => {
    const a = await registerUser(app.baseUrl, { accountName: 'Agency A' });
    const b = await registerUser(app.baseUrl, { accountName: 'Agency B' });
    await setPlan(app.db, a.account.id, 'professional');
    await setPlan(app.db, b.account.id, 'professional');
    const bWebsite = await b.client.post('/api/websites', { name: 'B site', url: 'http://93.184.216.51' });
    const page = await a.client.post('/api/status-pages', { title: 'A Status', slug: 'a-status' });
    assert.equal(page.status, 201);
    const associate = await a.client.put(`/api/status-pages/${page.body.statusPage.id}/websites`, {
      websiteIds: [bWebsite.body.website.id],
    });
    assert.equal(associate.status, 422);
  });

  it('enforces custom branding on the Agency plan', async () => {
    const { client, account } = await registerUser(app.baseUrl);
    await setPlan(app.db, account.id, 'professional');
    const blocked = await client.post('/api/status-pages', {
      title: 'Branded',
      slug: 'branded-pro',
      accentColor: '#7c3aed',
    });
    assert.equal(blocked.status, 402);
    await setPlan(app.db, account.id, 'agency');
    const allowed = await client.post('/api/status-pages', {
      title: 'Branded',
      slug: 'branded-agency',
      accentColor: '#7c3aed',
    });
    assert.equal(allowed.status, 201);
    assert.equal(allowed.body.statusPage.accentColor, '#7c3aed');
  });

  it('rejects duplicate slugs', async () => {
    const { client, account } = await registerUser(app.baseUrl);
    await setPlan(app.db, account.id, 'professional');
    const first = await client.post('/api/status-pages', { title: 'One', slug: 'duplicate-slug' });
    assert.equal(first.status, 201);
    const second = await client.post('/api/status-pages', { title: 'Two', slug: 'duplicate-slug' });
    assert.equal(second.status, 409);
  });
});
