import './test-env.js';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  registerUser,
  setupTestApp,
  TestClient,
  tokenFromEmail,
  uniqueEmail,
  type TestApp,
} from './helpers.js';

describe('authentication', () => {
  let app: TestApp;
  before(async () => {
    app = await setupTestApp();
  });
  after(async () => {
    await app.close();
  });

  it('rejects state-changing requests without a CSRF token', async () => {
    const client = new TestClient(app.baseUrl);
    const response = await client.post('/api/auth/login', { email: 'x@example.com', password: 'whatever123' });
    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'CSRF_FAILED');
  });

  it('registers an account with a secure session cookie', async () => {
    const client = new TestClient(app.baseUrl);
    await client.bootstrapCsrf();
    const email = uniqueEmail();
    const response = await client.post('/api/auth/register', {
      name: 'Ada Lovelace',
      accountName: 'Ada Web Studio',
      email,
      password: 'SuperSecret123',
    });
    assert.equal(response.status, 201);
    assert.equal(response.body.user.email, email);
    assert.equal(response.body.user.emailVerified, false);
    assert.ok(client.sessionCookie);
    const setCookies = response.headers.getSetCookie().join('\n');
    assert.match(setCookies, /sw_session=[^;]+;.*HttpOnly/i);
    assert.match(setCookies, /sw_session=[^;]+;.*SameSite=Lax/i);

    const me = await client.get('/api/auth/me');
    assert.equal(me.status, 200);
    assert.equal(me.body.user.email, email);
    assert.equal(me.body.entitlements.planId, 'free');
    assert.equal(me.body.usage.maxWebsites, 2);
  });

  it('prevents duplicate email registration', async () => {
    const { email } = await registerUser(app.baseUrl);
    const second = new TestClient(app.baseUrl);
    await second.bootstrapCsrf();
    const response = await second.post('/api/auth/register', {
      name: 'Other',
      accountName: 'Other Studio',
      email,
      password: 'SuperSecret123',
    });
    assert.equal(response.status, 409);
    assert.equal(response.body.error.code, 'CONFLICT');
  });

  it('rejects weak passwords', async () => {
    const client = new TestClient(app.baseUrl);
    await client.bootstrapCsrf();
    const response = await client.post('/api/auth/register', {
      name: 'Weak',
      accountName: 'Weak Studio',
      email: uniqueEmail(),
      password: 'short',
    });
    assert.equal(response.status, 422);
    assert.equal(response.body.error.code, 'VALIDATION_ERROR');
  });

  it('verifies email via a signed-in one-time token', async () => {
    const { client, email } = await registerUser(app.baseUrl);
    const token = tokenFromEmail(email, 'verify');
    const response = await client.post('/api/auth/verify-email', { token });
    assert.equal(response.status, 200);
    const me = await client.get('/api/auth/me');
    assert.equal(me.body.user.emailVerified, true);

    // A token cannot be replayed.
    const replay = await client.post('/api/auth/verify-email', { token });
    assert.equal(replay.status, 401);
  });

  it('logs in with the correct password and rejects a wrong one', async () => {
    const { email, password } = await registerUser(app.baseUrl);
    const client = new TestClient(app.baseUrl);
    await client.bootstrapCsrf();
    const wrong = await client.post('/api/auth/login', { email, password: 'WrongPassword123' });
    assert.equal(wrong.status, 401);
    const good = await client.post('/api/auth/login', { email, password });
    assert.equal(good.status, 200);
    const me = await client.get('/api/auth/me');
    assert.equal(me.status, 200);
  });

  it('resets a password by email token and revokes old sessions', async () => {
    const { client, email } = await registerUser(app.baseUrl);
    const forgotClient = new TestClient(app.baseUrl);
    await forgotClient.bootstrapCsrf();
    const forgot = await forgotClient.post('/api/auth/forgot-password', { email });
    assert.equal(forgot.status, 200);

    const token = tokenFromEmail(email, 'reset');
    const reset = await forgotClient.post('/api/auth/reset-password', { token, password: 'BrandNewPass456' });
    assert.equal(reset.status, 200);

    const oldSession = await client.get('/api/auth/me');
    assert.equal(oldSession.status, 401);

    const loginClient = new TestClient(app.baseUrl);
    await loginClient.bootstrapCsrf();
    const login = await loginClient.post('/api/auth/login', { email, password: 'BrandNewPass456' });
    assert.equal(login.status, 200);
  });

  it('logs out and clears the session', async () => {
    const { client } = await registerUser(app.baseUrl);
    const logout = await client.post('/api/auth/logout');
    assert.equal(logout.status, 204);
    const me = await client.get('/api/auth/me');
    assert.equal(me.status, 401);
  });

  it('lists and revokes sessions without touching other users', async () => {
    const { client } = await registerUser(app.baseUrl);
    const second = new TestClient(app.baseUrl);
    await second.bootstrapCsrf();
    const me = await client.get('/api/auth/me');
    const login = await second.post('/api/auth/login', { email: me.body.user.email, password: 'SuperSecret123' });
    assert.equal(login.status, 200);

    const sessions = await client.get('/api/auth/sessions');
    assert.equal(sessions.status, 200);
    assert.equal(sessions.body.sessions.length, 2);
    const other = sessions.body.sessions.find((s: any) => !s.current);
    const revoke = await client.delete(`/api/auth/sessions/${other.id}`);
    assert.equal(revoke.status, 204);
    const after = await client.get('/api/auth/sessions');
    assert.equal(after.body.sessions.length, 1);
    const otherClientMe = await second.get('/api/auth/me');
    assert.equal(otherClientMe.status, 401);
  });
});
