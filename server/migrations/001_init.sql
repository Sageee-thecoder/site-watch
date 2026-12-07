-- SiteWatch initial schema
-- PostgreSQL-compatible; also runs on embedded PGlite.

create table if not exists plans (
  id text primary key,
  name text not null,
  price_cents integer not null default 0,
  max_websites integer not null,
  min_interval_minutes integer not null,
  history_days integer not null,
  features jsonb not null default '{}'::jsonb,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists accounts (
  id text primary key,
  name text not null,
  slug text not null unique,
  plan_id text not null references plans(id),
  stripe_customer_id text,
  stripe_subscription_id text,
  subscription_status text not null default 'active',
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists users (
  id text primary key,
  account_id text not null references accounts(id) on delete cascade,
  email text not null unique,
  name text not null,
  password_hash text not null,
  role text not null default 'owner' check (role in ('owner', 'admin', 'member')),
  email_verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists users_account_idx on users(account_id);

create table if not exists sessions (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  token_hash text not null unique,
  ip text,
  user_agent text,
  expires_at timestamptz not null,
  last_used_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists sessions_user_idx on sessions(user_id);

create table if not exists email_tokens (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  kind text not null check (kind in ('verify', 'reset')),
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists email_tokens_user_idx on email_tokens(user_id, kind);

create table if not exists audit_logs (
  id text primary key,
  account_id text not null references accounts(id) on delete cascade,
  user_id text references users(id) on delete set null,
  action text not null,
  target_type text,
  target_id text,
  metadata jsonb not null default '{}'::jsonb,
  ip text,
  created_at timestamptz not null default now()
);
create index if not exists audit_logs_account_idx on audit_logs(account_id, created_at desc);

create table if not exists clients (
  id text primary key,
  account_id text not null references accounts(id) on delete cascade,
  name text not null,
  company text,
  contact_name text,
  email text,
  phone text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists clients_account_idx on clients(account_id);

create table if not exists websites (
  id text primary key,
  account_id text not null references accounts(id) on delete cascade,
  client_id text references clients(id) on delete set null,
  name text not null,
  url text not null,
  interval_minutes integer not null default 10,
  enabled boolean not null default true,
  timeout_ms integer not null default 10000,
  expected_status_min integer not null default 200,
  expected_status_max integer not null default 399,
  last_status text not null default 'unknown' check (last_status in ('up', 'down', 'unknown', 'paused')),
  last_checked_at timestamptz,
  last_success_at timestamptz,
  last_failure_at timestamptz,
  last_response_ms integer,
  consecutive_failures integer not null default 0,
  next_check_at timestamptz not null default now(),
  ssl_valid boolean,
  ssl_expires_at timestamptz,
  ssl_checked_at timestamptz,
  ssl_error text,
  domain_expires_at timestamptz,
  domain_source text,
  domain_checked_at timestamptz,
  domain_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (account_id, url)
);
create index if not exists websites_account_idx on websites(account_id);
create index if not exists websites_client_idx on websites(client_id);
create index if not exists websites_due_idx on websites(enabled, next_check_at);

create table if not exists checks (
  id bigint generated always as identity primary key,
  website_id text not null references websites(id) on delete cascade,
  account_id text not null references accounts(id) on delete cascade,
  ok boolean not null,
  status_code integer,
  response_ms integer,
  error text,
  checked_at timestamptz not null default now()
);
create index if not exists checks_website_time_idx on checks(website_id, checked_at desc);
create index if not exists checks_account_time_idx on checks(account_id, checked_at desc);

create table if not exists check_rollups (
  website_id text not null references websites(id) on delete cascade,
  account_id text not null references accounts(id) on delete cascade,
  bucket_start timestamptz not null,
  checks integer not null default 0,
  failures integer not null default 0,
  avg_response_ms integer,
  max_response_ms integer,
  primary key (website_id, bucket_start)
);
create index if not exists check_rollups_account_time_idx on check_rollups(account_id, bucket_start desc);

create table if not exists ssl_checks (
  id bigint generated always as identity primary key,
  website_id text not null references websites(id) on delete cascade,
  account_id text not null references accounts(id) on delete cascade,
  valid boolean not null,
  expires_at timestamptz,
  days_left integer,
  error text,
  checked_at timestamptz not null default now()
);
create index if not exists ssl_checks_website_idx on ssl_checks(website_id, checked_at desc);

create table if not exists incidents (
  id text primary key,
  account_id text not null references accounts(id) on delete cascade,
  website_id text not null references websites(id) on delete cascade,
  status text not null default 'open' check (status in ('open', 'resolved')),
  cause text not null default 'http',
  error text,
  started_at timestamptz not null default now(),
  resolved_at timestamptz,
  duration_seconds integer,
  acknowledged_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists incidents_open_unique on incidents(website_id) where status = 'open';
create index if not exists incidents_account_idx on incidents(account_id, started_at desc);
create index if not exists incidents_website_idx on incidents(website_id, started_at desc);

create table if not exists notifications (
  id text primary key,
  account_id text not null references accounts(id) on delete cascade,
  user_id text references users(id) on delete cascade,
  website_id text references websites(id) on delete cascade,
  incident_id text references incidents(id) on delete set null,
  type text not null,
  subject text not null,
  body text not null,
  email_to text,
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed', 'skipped')),
  error text,
  dedupe_key text,
  sent_at timestamptz,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists notifications_dedupe_unique on notifications(dedupe_key) where dedupe_key is not null;
create index if not exists notifications_account_idx on notifications(account_id, created_at desc);

create table if not exists notification_preferences (
  id text primary key,
  account_id text not null references accounts(id) on delete cascade,
  user_id text not null unique references users(id) on delete cascade,
  email_enabled boolean not null default true,
  downtime boolean not null default true,
  recovery boolean not null default true,
  ssl boolean not null default true,
  domain boolean not null default true,
  reports boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists status_pages (
  id text primary key,
  account_id text not null references accounts(id) on delete cascade,
  slug text not null unique,
  title text not null,
  description text,
  is_public boolean not null default true,
  password_hash text,
  accent_color text not null default '#10b981',
  logo_url text,
  theme text not null default 'dark' check (theme in ('dark', 'light')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists status_pages_account_idx on status_pages(account_id);

create table if not exists status_page_websites (
  status_page_id text not null references status_pages(id) on delete cascade,
  website_id text not null references websites(id) on delete cascade,
  sort_order integer not null default 0,
  primary key (status_page_id, website_id)
);

create table if not exists jobs (
  id text primary key,
  type text not null,
  payload jsonb not null default '{}'::jsonb,
  dedupe_key text,
  status text not null default 'pending' check (status in ('pending', 'processing', 'done', 'failed')),
  run_at timestamptz not null default now(),
  attempts integer not null default 0,
  max_attempts integer not null default 5,
  locked_by text,
  locked_until timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists jobs_pending_dedupe on jobs(dedupe_key) where status = 'pending' and dedupe_key is not null;
create index if not exists jobs_poll_idx on jobs(status, run_at);

create table if not exists reports (
  id text primary key,
  account_id text not null references accounts(id) on delete cascade,
  client_id text references clients(id) on delete set null,
  period_start date not null,
  period_end date not null,
  status text not null default 'pending' check (status in ('pending', 'generating', 'ready', 'failed')),
  summary jsonb,
  file_path text,
  file_size integer,
  error text,
  created_at timestamptz not null default now(),
  generated_at timestamptz
);
create index if not exists reports_account_idx on reports(account_id, created_at desc);

create table if not exists invoices (
  id text primary key,
  account_id text not null references accounts(id) on delete cascade,
  stripe_invoice_id text unique,
  number text,
  amount_cents integer not null default 0,
  currency text not null default 'usd',
  status text not null default 'paid',
  period_start timestamptz,
  period_end timestamptz,
  hosted_invoice_url text,
  invoice_pdf_url text,
  created_at timestamptz not null default now()
);
create index if not exists invoices_account_idx on invoices(account_id, created_at desc);

create table if not exists stripe_events (
  id text primary key,
  type text not null,
  processed_at timestamptz,
  error text,
  created_at timestamptz not null default now()
);

create table if not exists schema_migrations (
  name text primary key,
  applied_at timestamptz not null default now()
);
