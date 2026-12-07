# Deployment

SiteWatch ships as a Node.js API that also serves the built React app, a separate monitoring worker, and PostgreSQL. TLS termination is handled by your reverse proxy.

## Option A: Render (render.yaml)

The repository includes a Render Blueprint (`render.yaml`) that provisions:
- a managed PostgreSQL database,
- `sitewatch-api` (Docker web service, serves the API and SPA),
- `sitewatch-worker` (Docker background worker running the scheduler and monitoring jobs).

Steps:

1. Push this repository to GitHub/GitLab (Render deploys from a Git repository; `git` is not required on the server itself).
2. In Render: **New → Blueprint**, select the repository, and apply `render.yaml`.
3. Fill in the secret environment variables Render prompts for (`SMTP_*`, `STRIPE_*`). You can leave Stripe empty to disable upgrades.
4. Open the `sitewatch-api` URL when the deploy finishes. `APP_URL`/`API_URL` default to Render's public URL via `RENDER_EXTERNAL_URL`.
5. If you attach a custom domain, set `APP_URL` and `API_URL` to `https://your-domain` and update the Stripe webhook to `https://your-domain/api/webhooks/stripe`.

Notes:
- The default plans in `render.yaml` (`starter` web/worker, `basic-256mb` database) are the smallest that keep monitoring continuously. Free web instances spin down when idle, which stops checks; adjust plans in the dashboard if you are only evaluating.
- Report PDFs are stored in PostgreSQL, so the API and worker do not need a shared disk.
- Migrations run automatically on the API service (`AUTO_MIGRATE=true`); the worker waits for the API health check in the Blueprint.

## Option B: Docker Compose

```bash
cp .env.docker.example .env
# Edit .env: POSTGRES_PASSWORD, APP_URL, COOKIE_SECURE, SMTP, Stripe...
docker compose up -d --build
```

This starts:
- `db` - PostgreSQL 17 with a persistent volume.
- `api` - HTTP API + SPA on port `4000`, runs migrations on startup, no embedded worker.
- `worker` - scheduler + monitoring/notification/report worker.

Open <http://localhost:4000> for a local test. Set `COOKIE_SECURE=true` only when you serve over HTTPS.

The API container's `/data` volume holds generated report PDFs; keep it shared with the worker and include it in backups.

## Option C: Manual / systemd

Requirements: Node.js 22+, PostgreSQL 14+.

```bash
npm ci
npm run build
cp .env.example .env      # edit values
npm run migrate           # or let the API auto-migrate once (AUTO_MIGRATE=true)
npm run start             # API + SPA on :4000
npm run worker:prod       # in a second service: scheduler + worker
```

Set `ENABLE_EMBEDDED_WORKER=false` for the API when running a separate worker, and `DATABASE_URL` for both processes.

Example units:

```ini
# /etc/systemd/system/sitewatch-api.service
[Unit]
Description=SiteWatch API
After=network.target postgresql.service
[Service]
User=sitewatch
WorkingDirectory=/srv/sitewatch
EnvironmentFile=/srv/sitewatch/.env
ExecStart=/usr/bin/npm run start
Restart=always
[Install]
WantedBy=multi-user.target
```

```ini
# /etc/systemd/system/sitewatch-worker.service
[Unit]
Description=SiteWatch monitoring worker
After=network.target postgresql.service
[Service]
User=sitewatch
WorkingDirectory=/srv/sitewatch
EnvironmentFile=/srv/sitewatch/.env
ExecStart=/usr/bin/npm run worker:prod
Restart=always
[Install]
WantedBy=multi-user.target
```

## Reverse proxy and TLS

The app must be reachable over HTTPS in production, and `APP_URL`, `API_URL` and `COOKIE_SECURE=true` must match.

Caddy (automatic TLS):

```
status.example.com {
  reverse_proxy 127.0.0.1:4000
}
```

Nginx:

```nginx
server {
  listen 443 ssl http2;
  server_name status.example.com;
  ssl_certificate     /etc/letsencrypt/live/status.example.com/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/status.example.com/privkey.pem;

  location / {
    proxy_pass http://127.0.0.1:4000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

The API trusts one proxy hop in production (`trust proxy = 1`), so client IPs in rate limiting and audit logs come from `X-Forwarded-For`. Do not expose port 4000 directly to the internet.

## Environment checklist

- `NODE_ENV=production`
- `DATABASE_URL` pointing at PostgreSQL (not the embedded database)
- `APP_URL` / `API_URL` = the public HTTPS origin
- `COOKIE_SECURE=true`
- `SMTP_*` + `MAIL_FROM` for real email
- `STRIPE_*` if selling subscriptions
- `AUTO_MIGRATE=true` for the single API process, or run `npm run migrate` before each deploy
- `ENABLE_EMBEDDED_WORKER=false`
- `ALLOW_PRIVATE_TARGETS` must stay unset/false

## Email

Any SMTP provider works (Postmark, Resend SMTP, Mailgun, SES, etc.). Without SMTP, mail is written to `$DATA_DIR/outbox` and no email is delivered - acceptable for development, never for production. Verify sender/domain DNS (SPF, DKIM, DMARC) with your provider.

## Stripe billing

1. Create recurring prices for Starter, Professional and Agency in the Stripe dashboard.
2. Set `STRIPE_SECRET_KEY`, `STRIPE_PRICE_STARTER`, `STRIPE_PRICE_PROFESSIONAL`, `STRIPE_PRICE_AGENCY`.
3. Add a webhook endpoint `https://your-domain/api/webhooks/stripe` and set `STRIPE_WEBHOOK_SECRET`.
4. Subscribe the endpoint to: `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`.

Entitlements are only changed by verified webhooks (or the downgrade-to-Free path). There is no mock payment success path. Without Stripe configured, upgrades are disabled and existing plans/downgrades still work.

## Backups

- PostgreSQL: `pg_dump -Fc` on a schedule (or managed snapshots).
- `$DATA_DIR/reports`: generated PDFs (can be regenerated, but back them up with the database for consistency).
- `.env`/secrets: back up in a secret manager, never in the repository.
- Test restores periodically.

## Scaling and operations

- Run multiple `worker` replicas freely; jobs are claimed atomically. `WORKER_CONCURRENCY` controls per-process parallelism.
- The API is designed around a single instance because rate limiting is in-memory. Move the limiter to Redis before running multiple API replicas.
- Monitor `/api/health` from your infrastructure monitor - and monitor the monitor (e.g., an external dead-man's switch).
- Logs are JSON on stdout; ship them to your log platform.
- Check `jobs` for rows stuck in `failed`, and `notifications` with `status='failed'` after SMTP incidents.

## Upgrades

```bash
git pull            # or deploy the new artifact
npm ci
npm run build
npm run migrate
# restart API and workers
```

Migrations are additive and tracked in `schema_migrations`. Take a database backup before upgrading.
