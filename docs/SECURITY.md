# Security

SiteWatch is multi-tenant software that makes outbound requests on behalf of users, so the threat model covers account takeover, cross-tenant access, SSRF/abuse of the monitoring network, and payment entitlement bypass.

## Authentication and sessions

- Passwords are hashed with **scrypt** (`N=16384, r=8, p=1`, 16-byte random salt, 64-byte output) and compared in constant time. Minimum 10 characters with a letter and a number.
- Sessions are opaque 256-bit random tokens. Only the SHA-256 hash is stored in the database. Cookies are `HttpOnly`, `SameSite=Lax`, `Secure` in production, with sliding 30-day expiry.
- Login rotates to a fresh session. Logout deletes it. Password reset and password change revoke all sessions (password change keeps the current one).
- Email verification and password reset use single-use, hashed, expiring tokens.
- Login and registration are rate limited; repeated failed logins are throttled per IP.

## Authorization and tenant isolation

- Every protected query is scoped by `account_id` (or `user_id` for personal notifications) from the authenticated session - never from request input. Cross-tenant object IDs return `404`.
- Roles (`owner`, `admin`, `member`) are enforced on billing and workspace settings.
- Plan entitlements are read from the `plans` table on the server for every gated action: website quota, minimum interval, history window, clients, status pages, PDF reports, branding and extra alert recipients. The frontend only reflects what the API reports.

## CSRF

- Double-submit cookie: a readable `sw_csrf` cookie must match the `X-CSRF-Token` header on every state-changing request.
- `Origin` is checked against the configured app/API origins when present.
- Cookies are `SameSite=Lax`.
- The Stripe webhook is exempt because it is authenticated by its signature instead.

## SSRF and monitoring abuse

- Only `http`/`https`, no embedded credentials, URL length limit, allowed ports.
- Every request - including each redirect hop - resolves DNS, rejects private, loopback, link-local, CGNAT, multicast, documentation, ULA, IPv4-mapped and other reserved ranges (IPv4 and IPv6), and **pins the socket to the validated IP**, defeating DNS rebinding.
- Redirects are followed manually (max 5), never automatically, so each `Location` is revalidated.
- TLS inspection also pins the validated IP.
- Worker jobs have timeouts, leases, bounded retries and concurrency limits; response bodies are capped at 1 MB.
- `ALLOW_PRIVATE_TARGETS` exists for tests only and must never be enabled in production.

## Input, output and headers

- Every request body is validated with Zod schemas; all SQL is parameterized.
- Helmet sets security headers with a strict CSP (`script-src 'self'`, no framing, no object embedding).
- JSON bodies are limited to 1 MB; errors never expose stack traces or internal details.
- External links in the UI use `rel="noreferrer noopener"`.

## Rate limiting and abuse

- Global 600 requests/minute per IP, plus tighter limits on login, registration, password reset, verification, manual checks, billing and public status pages.
- Passwords for private status pages are hashed with scrypt and the page endpoint is rate limited.
- **Limitation:** limiters are in-memory and assume one API instance. Use Redis or an edge WAF before horizontal scaling.

## Auditing and secrets

- Audit log for registration, login/logout, email verification, password changes/resets, website/client/status page/report changes, incident acknowledgement and billing changes, with IP and actor.
- Secrets come from environment variables and are never returned by the API. The Stripe webhook signature is verified before any state change; events are idempotent.
- Generated reports are served only to their owning account, from the server's report directory using a basename-joined path.

## Notifications and billing

- Email is sent through SMTP; failed sends are retried and surfaced in the notification record.
- Plan changes happen only through Stripe Checkout + signed webhooks, or a downgrade to Free. The browser cannot grant a plan.

## Known limitations / recommended hardening

- No MFA, no team invitation flow, no account deletion yet.
- No dedicated secrets manager integration.
- Single-region monitoring; no external reputation blocklist for monitored URLs beyond IP validation (add one if abuse appears).
- Add a production WAF/edge rate limit, database backups, dependency scanning (`npm audit`) and log alerting as part of your operations.

## Reporting

Report vulnerabilities privately to the maintainers. Do not open a public issue with exploit details.
