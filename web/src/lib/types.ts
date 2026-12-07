export type WebsiteStatus = 'up' | 'down' | 'unknown' | 'paused';

export interface User {
  id: string;
  name: string;
  email: string;
  role: 'owner' | 'admin' | 'member';
  emailVerified: boolean;
}

export interface Account {
  id: string;
  name: string;
  slug: string;
}

export interface Plan {
  id: string;
  name: string;
  priceCents: number;
}

export interface Entitlements {
  planId: string;
  planName: string;
  priceCents: number;
  maxWebsites: number;
  minIntervalMinutes: number;
  historyDays: number;
  clients: boolean;
  statusPages: boolean;
  pdfReports: boolean;
  whiteLabel: boolean;
  customBranding: boolean;
  advancedNotifications: boolean;
}

export interface MeResponse {
  user: User;
  account: Account;
  plan: Plan;
  entitlements: Entitlements;
  usage: { websites: number; maxWebsites: number };
}

export interface UptimeStats {
  checks: number;
  failures: number;
  uptimePct: number | null;
  avgResponseMs: number | null;
}

export interface WebsiteListItem {
  id: string;
  name: string;
  url: string;
  clientId: string | null;
  clientName: string | null;
  enabled: boolean;
  intervalMinutes: number;
  status: WebsiteStatus;
  lastCheckedAt: string | null;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  lastResponseMs: number | null;
  consecutiveFailures: number;
  uptime30d: number | null;
  ssl: { valid: boolean | null; expiresAt: string | null; checkedAt: string | null; error: string | null };
  domain: { expiresAt: string | null; source: string | null; checkedAt: string | null; error: string | null };
  openIncident: { id: string; startedAt: string } | null;
  createdAt: string;
}

export interface WebsiteDetail extends WebsiteListItem {
  client: { id: string; name: string; email: string | null } | null;
  timeoutMs: number;
  expectedStatusMin: number;
  expectedStatusMax: number;
}

export interface CheckRecord {
  checkedAt: string;
  ok: boolean;
  statusCode: number | null;
  responseMs: number | null;
  error: string | null;
}

export interface IncidentSummary {
  id: string;
  status: 'open' | 'resolved';
  startedAt: string;
  resolvedAt: string | null;
  durationSeconds: number | null;
  error: string | null;
  acknowledgedAt: string | null;
}

export interface WebsiteDetailResponse {
  website: WebsiteDetail;
  uptime: { h24: UptimeStats; d7: UptimeStats; d30: UptimeStats };
  historyDays: number;
  checks: CheckRecord[];
  incidents: IncidentSummary[];
  sslChecks: Array<{ checkedAt: string; valid: boolean; expiresAt: string | null; daysLeft: number | null; error: string | null }>;
  dailySeries: Array<{ day: string; uptimePct: number | null; avgResponseMs: number | null }>;
  responseSeries: Array<{ bucket: string; avgResponseMs: number | null; checks: number; failures: number }>;
}

export interface ClientRow {
  id: string;
  name: string;
  company: string | null;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  notes: string | null;
  websiteCount?: number;
  openIncidents?: number;
  createdAt: string;
  updatedAt: string;
}

export interface IncidentRow {
  id: string;
  websiteId: string;
  websiteName: string;
  websiteUrl: string;
  clientId: string | null;
  clientName: string | null;
  status: 'open' | 'resolved';
  cause: string;
  error: string | null;
  startedAt: string;
  resolvedAt: string | null;
  durationSeconds: number | null;
  acknowledgedAt: string | null;
}

export interface NotificationRow {
  id: string;
  type: string;
  subject: string;
  body: string;
  status: 'queued' | 'sent' | 'failed' | 'skipped';
  websiteId: string | null;
  websiteName: string | null;
  incidentId: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationPreferences {
  emailEnabled: boolean;
  downtime: boolean;
  recovery: boolean;
  ssl: boolean;
  domain: boolean;
  reports: boolean;
}

export interface StatusPageRow {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  isPublic: boolean;
  hasPassword: boolean;
  accentColor: string;
  logoUrl: string | null;
  theme: 'dark' | 'light';
  websiteCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface ReportRow {
  id: string;
  clientId: string | null;
  clientName: string | null;
  periodStart: string;
  periodEnd: string;
  status: 'pending' | 'generating' | 'ready' | 'failed';
  fileSize: number | null;
  error: string | null;
  createdAt: string;
  generatedAt: string | null;
}

export interface PlanInfo {
  id: string;
  name: string;
  priceCents: number;
  maxWebsites: number;
  minIntervalMinutes: number;
  historyDays: number;
  features: {
    clients: boolean;
    statusPages: boolean;
    pdfReports: boolean;
    whiteLabel: boolean;
    customBranding: boolean;
    advancedNotifications: boolean;
  };
}

export interface BillingResponse {
  plan: { id: string; name: string; priceCents: number };
  subscription: {
    status: string;
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
    managedByStripe: boolean;
  };
  usage: { websites: number; maxWebsites: number };
  plans: PlanInfo[];
  invoices: Array<{
    id: string;
    number: string | null;
    amountCents: number;
    currency: string;
    status: string;
    periodStart: string | null;
    periodEnd: string | null;
    hostedInvoiceUrl: string | null;
    invoicePdfUrl: string | null;
    createdAt: string;
  }>;
  billingConfigured: boolean;
  configuredPlans: string[];
}

export interface DashboardResponse {
  stats: {
    websites: number;
    operational: number;
    down: number;
    unknown: number;
    paused: number;
    uptime30d: number | null;
    avgResponseMs24h: number | null;
    checks30d: number;
  };
  plan: { id: string; name: string; maxWebsites: number; usedWebsites: number; historyDays: number };
  websites: Array<{
    id: string;
    name: string;
    url: string;
    enabled: boolean;
    status: WebsiteStatus;
    lastCheckedAt: string | null;
    lastResponseMs: number | null;
    uptime30d: number | null;
    sslExpiresAt: string | null;
    domainExpiresAt: string | null;
    clientName: string | null;
    openIncidentId: string | null;
  }>;
  recentIncidents: Array<{
    id: string;
    websiteName: string;
    status: string;
    startedAt: string;
    resolvedAt: string | null;
    durationSeconds: number | null;
    error: string | null;
  }>;
  recentNotifications: Array<{ id: string; type: string; subject: string; status: string; readAt: string | null; createdAt: string }>;
  unreadNotifications: number;
  responseTrend: Array<{ bucket: string; checks: number; failures: number; avgResponseMs: number | null }>;
  expirations: Array<{ websiteId: string; websiteName: string; kind: 'ssl' | 'domain'; expiresAt: string; daysLeft: number }>;
  generatedAt: string;
}

export interface SessionRow {
  id: string;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  current: boolean;
}

export interface AuditLogRow {
  id: string;
  action: string;
  targetType: string | null;
  targetId: string | null;
  metadata: Record<string, unknown>;
  ip: string | null;
  userName: string | null;
  createdAt: string;
}

export interface PublicStatusResponse {
  page: {
    slug: string;
    title: string;
    description: string | null;
    theme: 'dark' | 'light';
    accentColor: string;
    logoUrl: string | null;
    isPublic: boolean;
  };
  overallStatus: 'operational' | 'degraded';
  websites: Array<{
    id: string;
    name: string;
    status: WebsiteStatus;
    lastCheckedAt: string | null;
    ssl: { valid: boolean | null; expiresAt: string | null };
    uptime: { h24: number | null; d7: number | null; d30: number | null };
  }>;
  activeIncidents: Array<{ id: string; websiteName: string; startedAt: string; acknowledged: boolean }>;
  pastIncidents: Array<{ id: string; websiteName: string; startedAt: string; resolvedAt: string | null; durationSeconds: number | null }>;
  updatedAt: string;
}
