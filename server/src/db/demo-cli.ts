import { getDb, closeDb } from './index.js';
import { migrate } from './migrate.js';
import { config } from '../config.js';
import { createMailer } from '../services/email.js';
import { hashPassword } from '../lib/password.js';
import { newId } from '../lib/ids.js';
import { runHttpCheck } from '../services/monitor.js';
import { runSslCheck } from '../services/ssl.js';
import { runDomainCheck } from '../services/domain.js';
import { createReport, generateReport } from '../services/reports.js';
import type { AppContext } from '../context.js';
import type { Account, User, Website } from '../types/models.js';

/**
 * Creates an evaluator account with real monitored websites.
 * Never runs automatically; refuses to run in production without an override.
 */
if (config.isProduction && process.env.ALLOW_DEMO_SEED !== 'true') {
  console.error('Refusing to seed demo data in production. Set ALLOW_DEMO_SEED=true to override.');
  process.exit(1);
}

const db = await getDb();
await migrate(db);
const ctx: AppContext = { db, cfg: config, mailer: createMailer(config, config.dataDir) };

const DEMO_EMAIL = 'demo@sitewatch.dev';
const DEMO_PASSWORD = 'DemoPassword123';

let user = await db.one<User>('select * from users where email = $1', [DEMO_EMAIL]);
let account: Account;
if (!user) {
  const accountId = newId();
  const userId = newId();
  await db.query('insert into accounts (id, name, slug, plan_id) values ($1,$2,$3,$4)', [
    accountId,
    'Northwind Web Studio',
    'northwind-demo',
    'agency',
  ]);
  await db.query(
    `insert into users (id, account_id, email, name, password_hash, role, email_verified_at)
     values ($1,$2,$3,$4,$5,'owner', now())`,
    [userId, accountId, DEMO_EMAIL, 'Demo Owner', await hashPassword(DEMO_PASSWORD)],
  );
  user = (await db.one<User>('select * from users where id = $1', [userId]))!;
  account = (await db.one<Account>('select * from accounts where id = $1', [accountId]))!;
} else {
  account = (await db.one<Account>('select * from accounts where id = $1', [user.account_id]))!;
  await db.query("update accounts set plan_id = 'agency', updated_at = now() where id = $1", [account.id]);
  await db.query('update users set password_hash = $2, email_verified_at = coalesce(email_verified_at, now()) where id = $1', [
    user.id,
    await hashPassword(DEMO_PASSWORD),
  ]);
}

let client = await db.one<{ id: string }>('select id from clients where account_id = $1 and name = $2', [
  account.id,
  'Acme Corporation',
]);
if (!client) {
  client = await db.one<{ id: string }>(
    `insert into clients (id, account_id, name, company, contact_name, email, phone, notes)
     values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
    [
      newId(),
      account.id,
      'Acme Corporation',
      'Acme Corp',
      'Jordan Ellis',
      'jordan@acme.example',
      '+1 555 0100',
      'Hosting on Cloudflare. Domain renews annually. Prefers email for incident updates.',
    ],
  );
}

const siteDefinitions = [
  { name: 'Example Site', url: 'https://example.com', clientId: client?.id ?? null, healthy: true },
  { name: 'Node.js', url: 'https://nodejs.org', clientId: null, healthy: true },
  { name: 'Vite', url: 'https://vitejs.dev', clientId: null, healthy: true },
  { name: 'Acme Checkout', url: 'https://example.com/definitely-missing-page', clientId: client?.id ?? null, healthy: false },
];

const websites: Array<Website & { healthy: boolean }> = [];
for (const definition of siteDefinitions) {
  let website = await db.one<Website>('select * from websites where account_id = $1 and url = $2', [account.id, definition.url]);
  if (!website) {
    website = await db.one<Website>(
      `insert into websites (id, account_id, client_id, name, url, interval_minutes, next_check_at)
       values ($1,$2,$3,$4,$5,5, now() + interval '10 minutes') returning *`,
      [newId(), account.id, definition.clientId, definition.name, definition.url],
    );
  }
  if (website) websites.push({ ...website, healthy: definition.healthy });
}

console.log('Running real checks (this may take a few seconds)…');
for (const website of websites) {
  try {
    if (website.healthy) {
      await runHttpCheck(ctx, website.id);
    } else {
      // Two consecutive failures open a real incident and queue notifications.
      await runHttpCheck(ctx, website.id);
      await runHttpCheck(ctx, website.id);
    }
  } catch (error) {
    console.warn(`check failed for ${website.url}:`, String(error));
  }
}
const primary = websites[0];
if (primary) {
  await runSslCheck(ctx, primary.id).catch(() => undefined);
  await runDomainCheck(ctx, primary.id).catch(() => undefined);
}

// Public status page (idempotent by slug).
const existingPage = await db.one<{ id: string }>('select id from status_pages where slug = $1', ['northwind-status']);
let statusPageId = existingPage?.id;
if (!statusPageId) {
  statusPageId = newId();
  await db.query(
    `insert into status_pages (id, account_id, slug, title, description, is_public, accent_color, theme)
     values ($1,$2,$3,$4,$5,true,$6,$7)`,
    [statusPageId, account.id, 'northwind-status', 'Northwind Status', 'Live availability of the sites we maintain for our clients.', '#10b981', 'dark'],
  );
}
for (const [index, website] of websites.filter((w) => w.healthy).entries()) {
  await db.query(
    `insert into status_page_websites (status_page_id, website_id, sort_order) values ($1,$2,$3)
     on conflict do nothing`,
    [statusPageId, website.id, index],
  );
}

// One real PDF report for the current month so the Reports UI has content.
const month = new Date().toISOString().slice(0, 7);
const existingReport = await db.one<{ id: string }>(
  "select id from reports where account_id = $1 and client_id = $2 and status = 'ready' limit 1",
  [account.id, client?.id ?? null],
);
if (!existingReport) {
  const report = await createReport(ctx, account.id, client?.id ?? null, month);
  await generateReport(ctx, report.id).catch((error) => console.warn('report generation failed:', String(error)));
}

console.log('');
console.log('Demo workspace ready');
console.log('  URL:      http://localhost:4000');
console.log(`  Email:    ${DEMO_EMAIL}`);
console.log(`  Password: ${DEMO_PASSWORD}`);
console.log('  Plan:     Agency (all features)');
console.log('  Data:     real HTTP checks against public websites');
console.log('');
await closeDb();
