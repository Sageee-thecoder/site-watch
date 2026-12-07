import './test-env.js';
import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createDb, type Db } from '../db/index.js';
import { migrate } from '../db/migrate.js';
import { createMailer, clearTestOutbox, getTestOutbox, type CapturedEmail } from '../services/email.js';
import { createApp } from '../app.js';
import { config } from '../config.js';
import type { AppContext } from '../context.js';
import { resetRateLimits } from '../lib/rate-limit.js';

export interface TestApp {
  db: Db;
  ctx: AppContext;
  server: Server;
  baseUrl: string;
  close(): Promise<void>;
}

export async function setupTestApp(overrides: Partial<AppContext['cfg']> = {}): Promise<TestApp> {
  resetRateLimits();
  clearTestOutbox();
  const db = await createDb({ memory: true });
  await migrate(db);
  const cfg = { ...config, ...overrides } as AppContext['cfg'];
  const ctx: AppContext = { db, cfg, mailer: createMailer(cfg, cfg.dataDir) };
  const app = createApp(ctx);
  const server = app.listen(0);
  await once(server, 'listening');
  const port = (server.address() as AddressInfo).port;
  return {
    db,
    ctx,
    server,
    baseUrl: `http://127.0.0.1:${port}`,
    async close() {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await db.close();
    },
  };
}

export interface ApiResponse {
  status: number;
  body: any;
  headers: Headers;
  text: string;
}

export class TestClient {
  private cookies = new Map<string, string>();

  constructor(private baseUrl: string) {}

  get csrf(): string {
    return this.cookies.get('sw_csrf') ?? '';
  }

  get sessionCookie(): string | undefined {
    return this.cookies.get('sw_session');
  }

  async request(
    path: string,
    options: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
  ): Promise<ApiResponse> {
    const method = options.method ?? (options.body !== undefined ? 'POST' : 'GET');
    const headers: Record<string, string> = { ...options.headers };
    const cookieHeader = [...this.cookies.entries()]
      .filter(([, value]) => value)
      .map(([name, value]) => `${name}=${value}`)
      .join('; ');
    if (cookieHeader) headers.cookie = cookieHeader;
    if (options.body !== undefined) headers['content-type'] = 'application/json';
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) headers['x-csrf-token'] = this.csrf;

    const response = await fetch(this.baseUrl + path, {
      method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      redirect: 'manual',
    });
    for (const raw of response.headers.getSetCookie()) {
      const pair = raw.split(';')[0] ?? '';
      const index = pair.indexOf('=');
      if (index === -1) continue;
      const name = pair.slice(0, index);
      const value = pair.slice(index + 1);
      if (value) this.cookies.set(name, value);
      else this.cookies.delete(name);
    }
    const text = await response.text();
    let body: any = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }
    return { status: response.status, body, headers: response.headers, text };
  }

  get(path: string, headers?: Record<string, string>) {
    return this.request(path, { headers });
  }

  post(path: string, body?: unknown, headers?: Record<string, string>) {
    return this.request(path, { method: 'POST', body, headers });
  }

  patch(path: string, body?: unknown) {
    return this.request(path, { method: 'PATCH', body });
  }

  put(path: string, body?: unknown) {
    return this.request(path, { method: 'PUT', body });
  }

  delete(path: string) {
    return this.request(path, { method: 'DELETE' });
  }

  async bootstrapCsrf(): Promise<void> {
    await this.get('/api/auth/csrf');
  }
}

let counter = 0;
export function uniqueEmail(prefix = 'user'): string {
  counter += 1;
  return `${prefix}-${Date.now()}-${counter}@example.com`;
}

export async function registerUser(
  baseUrl: string,
  options: { email?: string; password?: string; name?: string; accountName?: string } = {},
): Promise<{ client: TestClient; user: any; account: any; email: string; password: string }> {
  // Tests create many accounts from one IP; keep production limits out of the way
  // unless a test is explicitly exercising them.
  resetRateLimits();
  const client = new TestClient(baseUrl);
  await client.bootstrapCsrf();
  const email = options.email ?? uniqueEmail();
  const password = options.password ?? 'SuperSecret123';
  const response = await client.post('/api/auth/register', {
    name: options.name ?? 'Test User',
    accountName: options.accountName ?? 'Test Workspace',
    email,
    password,
  });
  if (response.status !== 201) throw new Error(`register failed: ${response.status} ${response.text}`);
  return { client, user: response.body.user, account: response.body.account, email, password };
}

export async function setPlan(db: Db, accountId: string, planId: string): Promise<void> {
  await db.query('update accounts set plan_id = $2 where id = $1', [accountId, planId]);
}

export function latestEmailTo(email: string): CapturedEmail | undefined {
  return [...getTestOutbox()].reverse().find((mail) => mail.to === email);
}

export function tokenFromEmail(email: string, kind: 'verify' | 'reset'): string {
  const mail = latestEmailTo(email);
  if (!mail) throw new Error(`No email sent to ${email}`);
  const regex = new RegExp(`${kind}\\?token=([A-Za-z0-9_-]+)`);
  const match = mail.text.match(regex);
  if (!match) throw new Error(`No ${kind} token in email: ${mail.text}`);
  return match[1];
}

export async function insertWebsite(
  db: Db,
  accountId: string,
  url: string,
  extra: { name?: string; interval?: number } = {},
): Promise<string> {
  const id = crypto.randomUUID();
  await db.query(
    `insert into websites (id, account_id, name, url, interval_minutes, next_check_at)
     values ($1,$2,$3,$4,$5, now())`,
    [id, accountId, extra.name ?? 'Test site', url, extra.interval ?? 5],
  );
  return id;
}
