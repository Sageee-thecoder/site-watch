# API reference

Base URL: `/api` (same origin as the web app). All responses are JSON unless noted.

## Authentication

Cookie session: `sw_session` (HttpOnly). State-changing requests also need the double-submit CSRF token:

```
1. GET /api/auth/csrf               -> sets sw_csrf cookie, returns { csrfToken }
2. Send X-CSRF-Token: <token> on POST/PATCH/PUT/DELETE
```

Errors use:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Human readable", "details": [] } }
```

Common statuses: `401` unauthenticated, `402` plan limit/feature, `403` CSRF/origin/role, `404` not found (including cross-tenant), `409` conflict, `422` validation, `429` rate limited (`details.retryAfterSeconds`).

Dates are ISO-8601 strings. List endpoints accept `page` and `pageSize` where noted.

## Auth

| Method | Path | Description |
| --- | --- | --- |
| GET | `/auth/csrf` | Bootstrap CSRF cookie |
| POST | `/auth/register` | `{name, accountName, email, password}` - creates workspace + owner |
| POST | `/auth/login` | `{email, password}` |
| POST | `/auth/logout` | Revoke current session |
| GET | `/auth/me` | User, account, plan, entitlements, website usage |
| POST | `/auth/verify-email` | `{token}` |
| POST | `/auth/resend-verification` | Requires session |
| POST | `/auth/forgot-password` | `{email}` - always generic success |
| POST | `/auth/reset-password` | `{token, password}` - revokes sessions |
| GET | `/auth/sessions` | List active sessions |
| DELETE | `/auth/sessions/:id` | Revoke one of your sessions |

## Account

| Method | Path | Description |
| --- | --- | --- |
| GET | `/account` | Current profile/plan summary |
| PATCH | `/account` | `{name?, accountName?}` |
| POST | `/account/password` | `{currentPassword, newPassword}` |
| GET | `/account/audit-logs` | Recent audit events (100) |

## Dashboard

| Method | Path | Description |
| --- | --- | --- |
| GET | `/dashboard` | Stats, websites, incidents, response trend, expirations, notifications, plan usage |

## Websites

| Method | Path | Description |
| --- | --- | --- |
| GET | `/websites` | Query: `search`, `status` (`up/down/paused`), `clientId`, `page`, `pageSize` |
| POST | `/websites` | `{name, url, intervalMinutes?, clientId?, enabled?}` |
| GET | `/websites/:id` | Detail: uptime 24h/7d/30d, checks, incidents, SSL history, series |
| PATCH | `/websites/:id` | Partial update incl. `timeoutMs`, `expectedStatusMin/Max` |
| DELETE | `/websites/:id` | Remove website and history |
| POST | `/websites/:id/check` | Queue an immediate HTTP check |
| POST | `/websites/:id/ssl/check` | Queue an SSL inspection |
| POST | `/websites/:id/domain/lookup` | Queue RDAP lookup; `{force:true}` to replace a manual date |
| PATCH | `/websites/:id/domain` | `{expiresAt: "YYYY-MM-DD" | null}` manual override |
| GET | `/websites/:id/checks?range=24h` | Raw check history |

## Clients

| Method | Path | Description |
| --- | --- | --- |
| GET | `/clients` | List with website/open-incident counts |
| POST | `/clients` | `{name, company?, contactName?, email?, phone?, notes?}` |
| GET | `/clients/:id` | Detail + websites + incidents + reports + 30d uptime |
| PATCH | `/clients/:id` | Partial update |
| DELETE | `/clients/:id` | Websites become unassigned |

All client endpoints require the Professional plan or above.

## Incidents

| Method | Path | Description |
| --- | --- | --- |
| GET | `/incidents` | Query: `status`, `websiteId`, `clientId`, `page`, `pageSize` |
| GET | `/incidents/:id` | Incident + surrounding checks |
| POST | `/incidents/:id/acknowledge` | Mark acknowledged |

Incidents are created and resolved automatically by the monitoring engine.

## Status pages

| Method | Path | Description |
| --- | --- | --- |
| GET | `/status-pages` | List |
| POST | `/status-pages` | `{title, slug, description?, isPublic?, password?, accentColor?, logoUrl?, theme?, websiteIds?}` |
| GET | `/status-pages/:id` | Page + assigned websites |
| PATCH | `/status-pages/:id` | Partial update |
| PUT | `/status-pages/:id/websites` | `{websiteIds: string[]}` |
| DELETE | `/status-pages/:id` | Delete |

Public (no auth): `GET /public/status/:slug`, with header `x-status-password` for private pages (`401` codes `STATUS_PASSWORD_REQUIRED` / `STATUS_PASSWORD_INVALID`). The public payload only exposes display data - never account, client, URL or error internals.

## Reports

| Method | Path | Description |
| --- | --- | --- |
| GET | `/reports` | List |
| POST | `/reports` | `{month: "YYYY-MM", clientId?}` - queues server-side PDF generation |
| GET | `/reports/:id` | Status + summary |
| GET | `/reports/:id/download` | `application/pdf` attachment |
| DELETE | `/reports/:id` | Delete row and PDF file |

PDF reports require the Professional plan or above.

## Notifications

| Method | Path | Description |
| --- | --- | --- |
| GET | `/notifications` | Query: `unread=true`, `limit` - own inbox |
| POST | `/notifications/read-all` | Mark all read |
| POST | `/notifications/:id/read` | Mark one read |
| GET | `/notifications/preferences` | Email preferences |
| PATCH | `/notifications/preferences` | `{emailEnabled?, downtime?, recovery?, ssl?, domain?, reports?}` |
| GET | `/notifications/recipients` | `{available, recipients}` - Agency only |
| POST | `/notifications/recipients` | `{email, name?}` - Agency only |
| DELETE | `/notifications/recipients/:id` | Agency only |

## Billing

| Method | Path | Description |
| --- | --- | --- |
| GET | `/billing` | Current plan/subscription, usage, plan catalogue, invoices, provider config |
| POST | `/billing/checkout` | `{planId}` - returns Stripe Checkout `{url}` (owner only) |
| POST | `/billing/portal` | Returns Stripe billing portal `{url}` (owner only) |
| POST | `/billing/cancel` | Cancel at period end, or downgrade to Free (owner only) |

## Webhooks and health

| Method | Path | Description |
| --- | --- | --- |
| POST | `/webhooks/stripe` | Raw Stripe event, verified with `stripe-signature` |
| GET | `/health` | `{ok, service, time}` plus a database round-trip |
