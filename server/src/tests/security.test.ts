import './test-env.js';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { registerUser, setPlan, setupTestApp, TestClient, type TestApp } from './helpers.js';
import { isPublicAddress, parseHttpUrl, resolvePublicHost } from '../lib/http-check.js';

describe('security and billing guardrails', () => {
  let app: TestApp;
  before(async () => {
    app = await setupTestApp();
  });
  after(async () => {
    await app.close();
  });

  it('classifies private, reserved and public IP addresses', () => {
    for (const address of [
      '127.0.0.1',
      '10.0.0.5',
      '172.16.4.2',
      '192.168.1.10',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '::1',
      'fe80::1',
      'fd00::1',
      '::ffff:127.0.0.1',
    ]) {
      assert.equal(isPublicAddress(address), false, `${address} should be blocked`);
    }
    for (const address of ['8.8.8.8', '93.184.216.34', '2606:4700:4700::1111']) {
      assert.equal(isPublicAddress(address), true, `${address} should be allowed`);
    }
  });

  it('blocks localhost resolution and credential-bearing URLs', async () => {
    await assert.rejects(() => resolvePublicHost('localhost'));
    assert.throws(() => parseHttpUrl('http://user:pass@example.com'));
    assert.throws(() => parseHttpUrl('file:///etc/passwd'));
    assert.throws(() => parseHttpUrl('not a url'));
  });

  it('never upgrades a plan for free', async () => {
    const { client } = await registerUser(app.baseUrl);
    const billing = await client.get('/api/billing');
    assert.equal(billing.status, 200);
    assert.equal(billing.body.plans.length, 4);
    assert.equal(billing.body.billingConfigured, false);
    const checkout = await client.post('/api/billing/checkout', { planId: 'starter' });
    assert.equal(checkout.status, 503);
    assert.equal(checkout.body.error.code, 'BILLING_NOT_CONFIGURED');
    const me = await client.get('/api/auth/me');
    assert.equal(me.body.entitlements.planId, 'free');
  });

  it('allows downgrading to Free without a payment provider', async () => {
    const { client, account } = await registerUser(app.baseUrl);
    const freeCancel = await client.post('/api/billing/cancel');
    assert.equal(freeCancel.status, 409);
    await setPlan(app.db, account.id, 'starter');
    const cancel = await client.post('/api/billing/cancel');
    assert.equal(cancel.status, 200);
    assert.equal(cancel.body.downgraded, true);
    const me = await client.get('/api/auth/me');
    assert.equal(me.body.entitlements.planId, 'free');
  });

  it('reads entitlements from the plans table rather than the code', async () => {
    await app.db.query("update plans set max_websites = 1 where id = 'free'");
    try {
      const { client } = await registerUser(app.baseUrl);
      const first = await client.post('/api/websites', { name: 'One', url: 'http://93.184.216.60' });
      assert.equal(first.status, 201);
      const second = await client.post('/api/websites', { name: 'Two', url: 'http://93.184.216.61' });
      assert.equal(second.status, 402);
    } finally {
      await app.db.query("update plans set max_websites = 2 where id = 'free'");
    }
  });

  it('rate limits repeated login attempts', async () => {
    const { email } = await registerUser(app.baseUrl);
    const client = new TestClient(app.baseUrl);
    await client.bootstrapCsrf();
    let lastStatus = 0;
    for (let attempt = 0; attempt < 11; attempt += 1) {
      const response = await client.post('/api/auth/login', { email, password: 'WrongPassword123' });
      lastStatus = response.status;
    }
    assert.equal(lastStatus, 429);
  });
});
