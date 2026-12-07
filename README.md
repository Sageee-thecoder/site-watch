# SiteWatch

**Know when your clients' websites have problems before your clients do.**

SiteWatch is a website monitoring and client reporting SaaS for freelance web developers, designers, small agencies and maintenance providers. It watches uptime, response time, SSL certificates and domain expiry, opens incidents automatically, sends alerts, and turns a month of monitoring into client-ready status pages and PDF reports.

This is a working full-stack product, not a dashboard template: every check is a real HTTP/TLS request, every number comes from the database, and every paid feature is enforced by the API.

---

## What it does

**Monitoring**
- Real scheduled HTTP checks per website (configurable interval, timeout, expected status range).
- Uptime, response-time history, last success/failure, consecutive failures.
- SSL certificate inspection (validity, expiry date, issuer chain trust, warning thresholds).
- Domain expiry tracking via RDAP, with manual override.
- Incident detection after 2 consecutive failures, recovery tracking, downtime duration.
- Plan-based history retention with hourly rollups.

**Alerts**
- Email alerts for downtime, recovery, SSL problems/expiry, domain expiry and report readiness.
- Per-user notification preferences and in-app notification inbox.
- Extra alert recipients on the Agency plan (shared inbox, client contact).
- Dev mailbox writes emails to `server/data/outbox` when SMTP is not configured.

**Client work**
- Clients with contact details and notes; websites grouped under clients.
- Branded public or password-protected status pages with per-service uptime.
- Monthly PDF maintenance reports (uptime, incidents, downtime, response time, SSL, domain) generated server-side with PDFKit.
- White-label report branding on Agency.

**Business**
- Free / Starter / Professional / Agency plans seeded in the database.
- Server-side entitlement checks for every gated feature, website quota, interval and history window.
- Stripe Checkout upgrades, billing portal, downgrade to Free, invoice history from signed webhooks.

---

## Architecture

```
┌──────────────────────────┐        REST /api        ┌─────────────────────────────┐
│ React 19 + TypeScript    │ ──────────────────────▶ │ Express API (Node + TS)     │
│ Vite + Tailwind CSS      │ ◀────────────────────── │ sessions · CSRF · limits    │
│ SPA served by the API    │                         │ tenant-scoped services      │
└──────────────────────────┘                         └──────────────┬──────────────┘
                                                                    │
                                                     ┌──────────────▼──────────────┐
                                                     │ PostgreSQL                  │
                                                     │ (PGlite embedded in dev)    │
                                                     │ accounts · websites · checks │
                                                     │ incidents · jobs · reports  │
                                                     └──────────────┬──────────────┘
                                                                    │ durable jobs
                                                     ┌──────────────▼──────────────┐
                                                     │ Scheduler + Worker          │
                                                     │ (separate process in prod)  │
                                                     └──────────────┬──────────────┘
                                                                    │
                    ┌───────────────┬───────────────┬───────────────┼───────────────┐
                    ▼               ▼               ▼               ▼               ▼
              HTTP checks      TLS inspect      RDAP domain     SMTP email      PDF reports
           (SSRF-safe, pinned)  (pinned DNS)      lookup         notifications    (PDFKit)
```

| Layer | Choice | Why |
| --- | --- | --- |
| Frontend | React 19, TypeScript, Vite, Tailwind CSS 3.4 | Fast builds, a small design system, no UI framework lock-in |
| API | Node.js, Express 4, TypeScript | Familiar, explicit middleware, easy to audit |
| Database | PostgreSQL 17 in production, PGlite embedded in dev/tests | Real PostgreSQL semantics locally with zero infrastructure |
| Queue | PostgreSQL-backed durable job queue | One source of truth, survives restarts, no extra service; handlers are transport-agnostic if you later add Redis |
| Workers | Separate scheduler + worker process | Independent scaling and restart of monitoring |
| Email | SMTP via Nodemailer (dev outbox fallback) | Works with any transactional provider |
| Billing | Stripe Checkout + webhooks | Server-verified entitlements, no client trust |
| PDF | PDFKit | Server-side, no browser dependency |

The API also serves the built SPA, so production is one HTTP origin (cookies stay same-site) behind one reverse proxy.

---

## Quick start (development)

Requirements: **Node.js 22+** (developed on Node 26) and npm. No database server is needed for local development.

```bash
npm install
cp .env.example .env

# Build the web app once (the API serves web/dist in dev too)
npm run build -w web        # or: npm run dev:web for the Vite dev server

# Apply migrations and start the API + embedded worker
npm run migrate
npm run dev:server
```

Open <http://localhost:4000>. The Vite dev server alternative (`npm run dev:web`, <http://localhost:5173>) proxies `/api` to port 4000.

Create an account, add a public website, and the embedded scheduler/worker will start checking it. In development, sent emails are written to `server/data/outbox/*.txt`.

### Optional demo workspace

```bash
npm run demo:seed
```

Creates `demo@sitewatch.dev` / `DemoPassword123` on the Agency plan with real monitored public websites, a client, a status page and a generated PDF report. It refuses to run in production unless `ALLOW_DEMO_SEED=true`.

---

## Configuration

All settings are environment variables; `.env.example` documents every one. The important ones:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `4000` | API port |
| `APP_URL` | `http://localhost:<PORT>` | Public web URL used in emails and redirects (use `:5173` with Vite) |
| `API_URL` | `http://localhost:4000` | Public API URL (origin allow-list) |
| `DATABASE_URL` | — | PostgreSQL connection string. Empty = embedded PGlite |
| `DATA_DIR` | `./data` | PGlite data, report PDFs, dev mailbox |
| `AUTO_MIGRATE` | `true` | Run migrations at API startup |
| `COOKIE_SECURE` | `false` (true in production) | Requires HTTPS when true |
| `SESSION_DAYS` | `30` | Sliding session lifetime |
| `ENABLE_EMBEDDED_WORKER` | `true` in dev | Run scheduler/worker inside the API |
| `WORKER_CONCURRENCY` | `5` | Parallel monitoring jobs |
| `CHECK_TIMEOUT_MS` | `10000` | Default HTTP check timeout |
| `ALLOW_PRIVATE_TARGETS` | `false` | **Testing only.** Allows private IPs |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` | — | Transactional email |
| `MAIL_FROM` | `SiteWatch <alerts@sitewatch.dev>` | From address |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_*` | — | Billing (upgrades disabled without them) |

Production requires `DATABASE_URL`, real SMTP, `COOKIE_SECURE=true` behind HTTPS, and a strong deployment password.

---

## Monitoring engine

- The **scheduler** claims due websites atomically (`next_check_at`) and enqueues deduplicated `check:http` jobs.
- The **worker** performs the check, records the raw result and updates the hourly rollup, then updates the website state. Two consecutive failures open one incident; the next success resolves it and records downtime.
- SSL is refreshed every 12 hours and on demand; domain expiry every 24 hours via RDAP. Warning emails are deduplicated per threshold (30/14/7/3/1 days).
- Jobs are leased, retried with exponential backoff, and reclaimed if a worker dies.
- Retention deletes raw checks after 14 days and rollups/SSL history after the plan's history window.
- **SSRF protection:** URLs must be public http(s), no credentials, allowed ports only. Every check and every redirect hop is DNS-resolved, validated against private/reserved ranges, and the socket is pinned to the validated IP (defeating DNS rebinding). Redirects are followed manually and revalidated.

---

## Plans and entitlements

| Plan | Price | Websites | Min interval | History | Client work |
| --- | --- | --- | --- | --- | --- |
| Free | $0 | 2 | 30 min | 7 days | — |
| Starter | $9/mo | 10 | 10 min | 30 days | — |
| Professional | $19/mo | 30 | 5 min | 90 days | Clients, status pages, PDF reports |
| Agency | $49/mo | 100 | 1 min | 365 days | + custom branding, white-label, extra alert recipients |

Limits live in the `plans` table (`features` JSONB), not in the code; editing a row changes enforcement after restart. Prices are initial hypotheses and should be validated with customers.

---

## Testing

```bash
npm test          # 40 backend integration tests (real PGlite, real HTTP/TLS fixtures)
npm run build     # type-check and build server + web
```

Coverage includes registration/login/verification/reset, session revocation, CSRF rejection, tenant isolation on every resource, plan quota/interval/feature enforcement, entitlement source-of-truth, SSRF classification, login rate limiting, real HTTP monitoring, incident open/recover, scheduled checks, TLS certificate inspection against a local TLS server, PDF generation/download, retention, status pages (public/private/cross-tenant), notifications/preferences, agency extra recipients, dashboard aggregation, and billing guardrails (no free upgrades).

Optional browser check (requires Chrome or `CHROME_PATH`, the demo seed and a running server):

```bash
npm run demo:seed
npm run dev:server
npm run ui:check
```

---

## Project structure

```
sitewatch/
├── server/
│   ├── migrations/           # versioned SQL (PostgreSQL-compatible)
│   └── src/
│       ├── app.ts            # Express assembly, static SPA
│       ├── index.ts          # API entry
│       ├── worker.ts         # scheduler + worker entry
│       ├── config.ts
│       ├── db/               # PGlite/PG adapter, migrations, demo seed
│       ├── lib/              # password, SSRF-safe HTTP, validation, rate limit
│       ├── middleware/       # auth, CSRF, errors
│       ├── routes/           # auth, account, dashboard, websites, clients,
│       │                     # incidents, status pages, reports, notifications, billing, webhooks
│       ├── services/         # monitoring, SSL, domain, incidents, queue,
│       │                     # scheduler, worker, email, reports, Stripe
│       └── tests/            # node:test integration suites
├── web/
│   └── src/
│       ├── components/       # design system + app shell
│       ├── lib/              # API client, auth, theme, types, formatters
│       └── pages/            # dashboard, websites, clients, incidents, status pages,
│                             # reports, notifications, billing, settings, auth, public status
├── docs/                     # deployment, security, API reference
├── Dockerfile / docker-compose.yml
└── .env.example
```

---

## Known scope and honest limitations

- Rate limiting is in-memory, so the API is assumed to be a single instance. Move the limiter to Redis before horizontal scale-out.
- One user account per workspace is created at signup. Roles (`owner`/`admin`/`member`) exist in the schema but team invitations are not implemented.
- The embedded PGlite database is for development/tests only. Use PostgreSQL for multiple processes.
- Monitoring is single-region; there is no global probe network.
- Domain expiry is best-effort RDAP plus a reliable manual override; not every TLD publishes data.
- Account deletion and team management are intentionally out of scope; nothing in the UI pretends otherwise.
- Stripe is the billing provider. Upgrades are simply unavailable until it is configured; there is no mock payment success path.

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md), [docs/SECURITY.md](docs/SECURITY.md) and [docs/API.md](docs/API.md).
