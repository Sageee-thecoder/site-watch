export interface PlanFeatures {
  clients?: boolean;
  statusPages?: boolean;
  pdfReports?: boolean;
  whiteLabel?: boolean;
  customBranding?: boolean;
  advancedNotifications?: boolean;
}

export interface Plan {
  id: string;
  name: string;
  price_cents: number;
  max_websites: number;
  min_interval_minutes: number;
  history_days: number;
  features: PlanFeatures;
  sort_order: number;
}

export interface Account {
  id: string;
  name: string;
  slug: string;
  plan_id: string;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  subscription_status: string;
  current_period_end: Date | null;
  cancel_at_period_end: boolean;
  created_at: Date;
  updated_at: Date;
}

export interface User {
  id: string;
  account_id: string;
  email: string;
  name: string;
  password_hash: string;
  role: 'owner' | 'admin' | 'member';
  email_verified_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export interface Session {
  id: string;
  user_id: string;
  token_hash: string;
  ip: string | null;
  user_agent: string | null;
  expires_at: Date;
  last_used_at: Date;
  created_at: Date;
}

export interface AuthContext {
  sessionId: string;
  user: {
    id: string;
    email: string;
    name: string;
    role: 'owner' | 'admin' | 'member';
    emailVerifiedAt: Date | null;
    accountId: string;
  };
  account: Account;
  plan: Plan;
}

export interface Client {
  id: string;
  account_id: string;
  name: string;
  company: string | null;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  notes: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface Website {
  id: string;
  account_id: string;
  client_id: string | null;
  name: string;
  url: string;
  interval_minutes: number;
  enabled: boolean;
  timeout_ms: number;
  expected_status_min: number;
  expected_status_max: number;
  last_status: 'up' | 'down' | 'unknown' | 'paused';
  last_checked_at: Date | null;
  last_success_at: Date | null;
  last_failure_at: Date | null;
  last_response_ms: number | null;
  consecutive_failures: number;
  next_check_at: Date;
  ssl_valid: boolean | null;
  ssl_expires_at: Date | null;
  ssl_checked_at: Date | null;
  ssl_error: string | null;
  domain_expires_at: Date | null;
  domain_source: string | null;
  domain_checked_at: Date | null;
  domain_error: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface Incident {
  id: string;
  account_id: string;
  website_id: string;
  status: 'open' | 'resolved';
  cause: string;
  error: string | null;
  started_at: Date;
  resolved_at: Date | null;
  duration_seconds: number | null;
  acknowledged_at: Date | null;
  created_at: Date;
}

export interface Notification {
  id: string;
  account_id: string;
  user_id: string | null;
  website_id: string | null;
  incident_id: string | null;
  type: string;
  subject: string;
  body: string;
  email_to: string | null;
  status: 'queued' | 'sent' | 'failed' | 'skipped';
  error: string | null;
  dedupe_key: string | null;
  sent_at: Date | null;
  read_at: Date | null;
  created_at: Date;
}

export interface StatusPage {
  id: string;
  account_id: string;
  slug: string;
  title: string;
  description: string | null;
  is_public: boolean;
  password_hash: string | null;
  accent_color: string;
  logo_url: string | null;
  theme: 'dark' | 'light';
  created_at: Date;
  updated_at: Date;
}

export interface Report {
  id: string;
  account_id: string;
  client_id: string | null;
  period_start: string;
  period_end: string;
  status: 'pending' | 'generating' | 'ready' | 'failed';
  summary: Record<string, unknown> | null;
  file_path: string | null;
  file_data?: Uint8Array | null;
  file_size: number | null;
  error: string | null;
  created_at: Date;
  generated_at: Date | null;
}

export interface Job {
  id: string;
  type: string;
  payload: Record<string, unknown>;
  dedupe_key: string | null;
  status: 'pending' | 'processing' | 'done' | 'failed';
  run_at: Date;
  attempts: number;
  max_attempts: number;
  locked_by: string | null;
  locked_until: Date | null;
  last_error: string | null;
  created_at: Date;
  updated_at: Date;
}
