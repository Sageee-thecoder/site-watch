-- Agency advanced notifications: additional alert recipients beyond workspace users.
create table if not exists alert_recipients (
  id text primary key,
  account_id text not null references accounts(id) on delete cascade,
  email text not null,
  name text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (account_id, email)
);
create index if not exists alert_recipients_account_idx on alert_recipients(account_id, active);
