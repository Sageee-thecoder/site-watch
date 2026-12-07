import './test-env.js';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { registerUser, setPlan, setupTestApp, type TestApp } from './helpers.js';

describe('websites, plans and tenant isolation', () => {
  let app: TestApp;
  before(async () => {
    app = await setupTestApp();
  });
  after(async () => {
    await app.close();
  });

  it('creates a website and returns its monitoring state', async () => {
    const { client } = await registerUser(app.baseUrl);
    const created = await client.post('/api/websites', { name: 'Acme', url: 'http://93.184.216.34' });
    assert.equal(created.status, 201);
    const id = created.body.website.id;
    assert.equal(created.body.website.status, 'unknown');
    assert.equal(created.body.website.uptime30d, null);

    const detail = await client.get(`/api/websites/${id}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.website.name, 'Acme');
    assert.equal(detail.body.uptime.h24.checks, 0);

    const list = await client.get('/api/websites');
    assert.equal(list.body.total, 1);
  });

  it('rejects SSRF targets, bad schemes and embedded credentials', async () => {
    const { client } = await registerUser(app.baseUrl);
    const privateIp = await client.post('/api/websites', { name: 'Internal', url: 'http://127.0.0.1' });
    assert.equal(privateIp.status, 422);
    assert.equal(privateIp.body.error.code, 'UNSAFE_URL');

    const localhost = await client.post('/api/websites', { name: 'Local', url: 'http://localhost:8080' });
    assert.equal(localhost.status, 422);

    const ftp = await client.post('/api/websites', { name: 'Ftp', url: 'ftp://93.184.216.34' });
    assert.equal(ftp.status, 422);
    assert.equal(ftp.body.error.code, 'INVALID_URL');

    const credentials = await client.post('/api/websites', {
      name: 'Creds',
      url: 'http://user:pass@93.184.216.34',
    });
    assert.equal(credentials.status, 422);
  });

  it('enforces website quota and minimum interval from the plan table', async () => {
    const { client } = await registerUser(app.baseUrl);
    const fast = await client.post('/api/websites', { name: 'Fast', url: 'http://93.184.216.38', intervalMinutes: 5 });
    assert.equal(fast.status, 402);
    assert.equal(fast.body.error.code, 'PLAN_INTERVAL_LIMIT');

    const first = await client.post('/api/websites', { name: 'One', url: 'http://93.184.216.35' });
    assert.equal(first.status, 201);
    const second = await client.post('/api/websites', { name: 'Two', url: 'http://93.184.216.36' });
    assert.equal(second.status, 201);
    const third = await client.post('/api/websites', { name: 'Three', url: 'http://93.184.216.37' });
    assert.equal(third.status, 402);
    assert.equal(third.body.error.code, 'PLAN_LIMIT_REACHED');
  });

  it('isolates tenants on every website operation', async () => {
    const a = await registerUser(app.baseUrl, { accountName: 'Tenant A' });
    const b = await registerUser(app.baseUrl, { accountName: 'Tenant B' });
    const created = await a.client.post('/api/websites', { name: 'Only A', url: 'http://93.184.216.40' });
    const id = created.body.website.id;

    assert.equal((await b.client.get(`/api/websites/${id}`)).status, 404);
    assert.equal((await b.client.patch(`/api/websites/${id}`, { name: 'Stolen' })).status, 404);
    assert.equal((await b.client.delete(`/api/websites/${id}`)).status, 404);
    assert.equal((await b.client.post(`/api/websites/${id}/check`)).status, 404);
    assert.equal((await b.client.patch(`/api/websites/${id}/domain`, { expiresAt: '2030-01-01' })).status, 404);

    const bList = await b.client.get('/api/websites');
    assert.equal(bList.body.total, 0);
    const aStill = await a.client.get(`/api/websites/${id}`);
    assert.equal(aStill.status, 200);
  });

  it('gates client management on the Professional plan and above', async () => {
    const { client, account } = await registerUser(app.baseUrl);
    const blocked = await client.post('/api/clients', { name: 'Blocked Client' });
    assert.equal(blocked.status, 402);
    assert.equal(blocked.body.error.code, 'FEATURE_NOT_INCLUDED');

    await setPlan(app.db, account.id, 'professional');
    const created = await client.post('/api/clients', { name: 'Acme Client', email: 'client@acme.example' });
    assert.equal(created.status, 201);
    const clientId = created.body.client.id;

    const website = await client.post('/api/websites', {
      name: 'Client site',
      url: 'http://93.184.216.41',
      clientId,
    });
    assert.equal(website.status, 201);
    assert.equal(website.body.website.clientId, clientId);

    const detail = await client.get(`/api/clients/${clientId}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.websites.length, 1);
  });

  it('updates and deletes a website within its tenant', async () => {
    const { client } = await registerUser(app.baseUrl);
    const created = await client.post('/api/websites', { name: 'Editable', url: 'http://93.184.216.42' });
    const id = created.body.website.id;
    const updated = await client.patch(`/api/websites/${id}`, { name: 'Renamed', intervalMinutes: 60 });
    assert.equal(updated.status, 200);
    const detail = await client.get(`/api/websites/${id}`);
    assert.equal(detail.body.website.name, 'Renamed');
    assert.equal(detail.body.website.intervalMinutes, 60);

    const deleted = await client.delete(`/api/websites/${id}`);
    assert.equal(deleted.status, 204);
    assert.equal((await client.get(`/api/websites/${id}`)).status, 404);
  });
});
