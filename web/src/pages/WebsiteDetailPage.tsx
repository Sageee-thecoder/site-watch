import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  Clock,
  Globe2,
  LockKeyhole,
  Pencil,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { useApi } from '../lib/hooks';
import { apiClient } from '../lib/api';
import { useToast } from '../lib/toast';
import type { ClientRow, Entitlements, WebsiteDetailResponse } from '../lib/types';
import {
  AreaChart,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Input,
  Modal,
  PageHeader,
  Select,
  Skeleton,
  StatusBadge,
  Toggle,
  UptimeBars,
} from '../components/ui';
import { formatDate, formatDateTime, formatDuration, formatMs, formatPercent, timeAgo } from '../lib/format';
import { cn } from '../lib/cn';

const INTERVALS = [1, 5, 10, 15, 30, 60, 120, 360, 720, 1440];

function intervalLabel(minutes: number): string {
  if (minutes < 60) return `Every ${minutes} min`;
  if (minutes === 60) return 'Every hour';
  if (minutes < 1440) return `Every ${minutes / 60} hours`;
  return 'Once a day';
}

function UptimeCard({ label, stats }: { label: string; stats: { uptimePct: number | null; checks: number; avgResponseMs: number | null } }) {
  const color = stats.uptimePct === null ? 'text-ink-400' : stats.uptimePct >= 99.9 ? 'text-brand-700 dark:text-brand-400' : stats.uptimePct >= 99 ? 'text-amber-600 dark:text-amber-400' : 'text-red-600 dark:text-red-400';
  return (
    <Card className="p-4">
      <div className="text-[10px] font-semibold uppercase tracking-[0.09em] text-ink-400 dark:text-ink-500">{label}</div>
      <div className={cn('mt-2 text-[24px] font-semibold leading-none tracking-[-0.04em] tabular-nums', color)}>{formatPercent(stats.uptimePct)}</div>
      <div className="mt-2 text-[11px] text-ink-400 dark:text-ink-500">
        {stats.checks} checks · {formatMs(stats.avgResponseMs)} avg
      </div>
    </Card>
  );
}

function daysUntil(value: string | null): number | null {
  if (!value) return null;
  return Math.ceil((new Date(value).getTime() - Date.now()) / 86_400_000);
}

export function WebsiteDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { me, refresh: refreshAuth } = useAuth();
  const { success, error: toastError } = useToast();
  const navigate = useNavigate();
  const detail = useApi<WebsiteDetailResponse>(id ? `/websites/${id}` : null);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [checking, setChecking] = useState(false);
  const [sslChecking, setSslChecking] = useState(false);
  const [lookupOpen, setLookupOpen] = useState(false);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [domainDate, setDomainDate] = useState('');
  const [savingDomain, setSavingDomain] = useState(false);

  const website = detail.data?.website;

  useEffect(() => {
    if (website?.domain.expiresAt) setDomainDate(new Date(website.domain.expiresAt).toISOString().slice(0, 10));
    else setDomainDate('');
  }, [website?.domain.expiresAt]);

  if (!me) return null;

  if (detail.loading && !detail.data) {
    return (
      <div>
        <Skeleton className="h-6 w-40" />
        <Skeleton className="mt-6 h-24 w-full" />
        <div className="mt-4 grid gap-4 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <Skeleton key={index} className="h-40" />
          ))}
        </div>
      </div>
    );
  }
  if (detail.error || !website) {
    return (
      <div>
        <Link to="/websites" className="mb-4 inline-flex items-center gap-1.5 text-xs text-ink-400 hover:text-ink-700 dark:hover:text-ink-200">
          <ArrowLeft className="h-3.5 w-3.5" /> Websites
        </Link>
        <ErrorState message={detail.error ?? 'Website not found'} onRetry={detail.refetch} />
      </div>
    );
  }

  const data = detail.data!;
  const sslDays = daysUntil(website.ssl.expiresAt);
  const domainDays = daysUntil(website.domain.expiresAt);
  const openIncident = website.openIncident;
  const avg7d = data.uptime.d7.avgResponseMs;
  const isUnusuallySlow = website.lastResponseMs !== null && avg7d !== null && website.lastResponseMs > Math.max(1500, avg7d * 2);

  const checkNow = async () => {
    setChecking(true);
    try {
      await apiClient.post(`/websites/${website.id}/check`);
      success('Check queued. Fresh results will appear in a moment.');
      window.setTimeout(() => detail.refetch(), 3500);
      window.setTimeout(() => detail.refetch(), 8000);
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Could not queue a check');
    } finally {
      window.setTimeout(() => setChecking(false), 2000);
    }
  };

  const recheckSsl = async () => {
    setSslChecking(true);
    try {
      await apiClient.post(`/websites/${website.id}/ssl/check`);
      success('SSL check queued');
      window.setTimeout(() => detail.refetch(), 3500);
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Could not queue an SSL check');
    } finally {
      window.setTimeout(() => setSslChecking(false), 2000);
    }
  };

  const saveDomain = async () => {
    setSavingDomain(true);
    try {
      await apiClient.patch(`/websites/${website.id}/domain`, { expiresAt: domainDate || null });
      success(domainDate ? 'Domain expiry date saved' : 'Domain expiry date cleared');
      detail.refetch();
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Could not save the domain date');
    } finally {
      setSavingDomain(false);
    }
  };

  const lookupDomain = async () => {
    setLookupBusy(true);
    try {
      await apiClient.post(`/websites/${website.id}/domain/lookup`, { force: website.domain.source === 'manual' });
      success('Domain lookup queued');
      setLookupOpen(false);
      window.setTimeout(() => detail.refetch(), 4000);
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Could not queue the domain lookup');
    } finally {
      setLookupBusy(false);
    }
  };

  const remove = async () => {
    setDeleting(true);
    try {
      await apiClient.delete(`/websites/${website.id}`);
      success('Website removed');
      navigate('/websites');
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Could not delete this website');
      setDeleting(false);
    }
  };

  return (
    <div>
      <Link to="/websites" className="mb-4 inline-flex items-center gap-1.5 text-xs text-ink-400 hover:text-ink-700 dark:hover:text-ink-200">
        <ArrowLeft className="h-3.5 w-3.5" /> Websites
      </Link>

      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            {website.name}
            <StatusBadge status={website.status} />
          </span>
        }
        description={
          <a href={website.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-ink-400 hover:text-brand-700 dark:hover:text-brand-400">
            {website.url} <ArrowUpRight className="h-3 w-3" />
          </a>
        }
        actions={
          <>
            <Button variant="outline" size="sm" icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => setEditOpen(true)}>
              Edit
            </Button>
            <Button variant="ghost" size="sm" className="text-red-600 hover:bg-red-50 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-950/40" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => setDeleteOpen(true)}>
              Delete
            </Button>
            <Button size="sm" loading={checking} icon={!checking ? <RefreshCw className="h-3.5 w-3.5" /> : undefined} onClick={checkNow}>
              Check now
            </Button>
          </>
        }
      />

      {openIncident && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-red-200/80 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span className="flex-1">
            An incident is ongoing since {formatDateTime(openIncident.startedAt)}.
          </span>
          <Badge tone="danger">Open incident</Badge>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <UptimeCard label="Uptime · 24 hours" stats={data.uptime.h24} />
        <UptimeCard label="Uptime · 7 days" stats={data.uptime.d7} />
        <UptimeCard label="Uptime · 30 days" stats={data.uptime.d30} />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Card>
            <CardHeader
              title="Response time"
              description="Hourly average · last 7 days"
              action={
                <div className="flex items-center gap-1.5">
                  {isUnusuallySlow && <Badge tone="warning">Unusually slow</Badge>}
                  <Badge tone="neutral">{formatMs(website.lastResponseMs)} last response</Badge>
                </div>
              }
            />
            <CardBody className="pt-4">
              <AreaChart
                data={data.responseSeries.map((point) => ({
                  label: new Date(point.bucket).toLocaleTimeString(undefined, { hour: 'numeric' }),
                  value: point.avgResponseMs,
                }))}
                height={210}
              />
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Uptime by day" description={`Daily availability · last ${data.historyDays} days`} />
            <CardBody>
              <UptimeBars data={data.dailySeries.map((day) => ({ label: day.day, value: day.uptimePct }))} className="h-10" />
              <div className="mt-3 flex items-center justify-between text-[10px] text-ink-400">
                <span>{data.dailySeries[0]?.day ?? 'No data yet'}</span>
                <span className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-[2px] bg-brand-500/80" /> ≥ 99.9%</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-[2px] bg-amber-400/80" /> ≥ 99%</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-[2px] bg-red-500/80" /> Below</span>
                </span>
                <span>Today</span>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Recent checks" description="Raw HTTP results (kept for 14 days)" />
            <div className="max-h-[420px] divide-y divide-ink-100 overflow-y-auto dark:divide-ink-800/80">
              {data.checks.length === 0 ? (
                <EmptyState icon={<Clock className="h-4 w-4" />} title="No checks yet" description="Results appear as soon as the worker runs the first check." className="py-8" />
              ) : (
                data.checks.map((check, index) => (
                  <div key={`${check.checkedAt}-${index}`} className="flex items-center gap-3 px-5 py-2.5">
                    {check.ok ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-brand-600 dark:text-brand-400" /> : <XCircle className="h-3.5 w-3.5 shrink-0 text-red-500" />}
                    <div className="min-w-0 flex-1">
                      <div className="text-xs text-ink-600 dark:text-ink-300">{formatDateTime(check.checkedAt)}</div>
                      {check.error && <div className="truncate text-[11px] text-red-600 dark:text-red-400" title={check.error}>{check.error}</div>}
                    </div>
                    <code className="text-[11px] tabular-nums text-ink-400">{check.statusCode ?? 'ERR'}</code>
                    <span className="w-16 text-right text-[11px] tabular-nums text-ink-500 dark:text-ink-400">{formatMs(check.responseMs)}</span>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Status" />
            <CardBody className="space-y-3 pt-4">
              <div className="flex items-center justify-between">
                <span className="text-xs text-ink-400">Current state</span>
                <StatusBadge status={website.status} />
              </div>
              {[
                ['Last check', timeAgo(website.lastCheckedAt)],
                ['Last success', timeAgo(website.lastSuccessAt)],
                ['Last failure', timeAgo(website.lastFailureAt)],
                ['Response', formatMs(website.lastResponseMs)],
                ['Interval', intervalLabel(website.intervalMinutes)],
              ].map(([label, value]) => (
                <div key={label} className="flex items-center justify-between text-xs">
                  <span className="text-ink-400">{label}</span>
                  <span className="font-medium text-ink-700 dark:text-ink-200">{value}</span>
                </div>
              ))}
              {!website.enabled && <div className="rounded-md bg-ink-100 px-2 py-1.5 text-[11px] text-ink-500 dark:bg-ink-800 dark:text-ink-400">Monitoring is paused for this website.</div>}
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="SSL certificate"
              action={
                <Button variant="ghost" size="sm" onClick={recheckSsl} loading={sslChecking} icon={!sslChecking ? <RefreshCw className="h-3 w-3" /> : undefined}>
                  Recheck
                </Button>
              }
            />
            <CardBody className="space-y-3 pt-4">
              {website.ssl.valid === null && !website.ssl.expiresAt ? (
                <p className="text-xs leading-5 text-ink-400">{website.ssl.error ?? 'No certificate data yet.'}</p>
              ) : (
                <>
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-ink-400">Certificate</span>
                    <Badge tone={website.ssl.valid ? (sslDays !== null && sslDays <= 14 ? 'warning' : 'success') : 'danger'}>
                      {website.ssl.valid ? 'Valid' : 'Problem'}
                    </Badge>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-ink-400">Expires</span>
                    <span className="font-medium text-ink-700 dark:text-ink-200">{formatDate(website.ssl.expiresAt)}</span>
                  </div>
                  {sslDays !== null && (
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-ink-400">Days left</span>
                      <span className={cn('font-medium tabular-nums', sslDays <= 14 ? 'text-amber-600 dark:text-amber-400' : 'text-ink-700 dark:text-ink-200')}>{sslDays}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-ink-400">Last checked</span>
                    <span className="text-ink-500 dark:text-ink-400">{timeAgo(website.ssl.checkedAt)}</span>
                  </div>
                  {website.ssl.error && <p className="rounded-md bg-red-50 px-2 py-1.5 text-[11px] leading-4 text-red-700 dark:bg-red-950/40 dark:text-red-300">{website.ssl.error}</p>}
                </>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Domain expiry"
              action={
                <Button variant="ghost" size="sm" onClick={() => (website.domain.source === 'manual' ? setLookupOpen(true) : void lookupDomain())} loading={lookupBusy} icon={!lookupBusy ? <Globe2 className="h-3 w-3" /> : undefined}>
                  Look up
                </Button>
              }
            />
            <CardBody className="space-y-3 pt-4">
              <div className="flex items-center justify-between">
                <span className="text-xs text-ink-400">Expires</span>
                <span className="text-xs font-medium text-ink-700 dark:text-ink-200">{formatDate(website.domain.expiresAt)}</span>
              </div>
              {domainDays !== null && (
                <div className="flex items-center justify-between text-xs">
                  <span className="text-ink-400">Days left</span>
                  <span className={cn('font-medium tabular-nums', domainDays <= 14 ? 'text-amber-600 dark:text-amber-400' : 'text-ink-700 dark:text-ink-200')}>{domainDays}</span>
                </div>
              )}
              <div className="flex items-center justify-between text-xs">
                <span className="text-ink-400">Source</span>
                <Badge tone="neutral">{website.domain.source === 'manual' ? 'Manual' : website.domain.source === 'rdap' ? 'Automatic' : 'Not set'}</Badge>
              </div>
              {website.domain.error && <p className="rounded-md bg-amber-50 px-2 py-1.5 text-[11px] leading-4 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">{website.domain.error}</p>}
              <div className="border-t border-ink-100 pt-3 dark:border-ink-800">
                <label className="label" htmlFor="domain-expiry">Set expiry date</label>
                <div className="flex gap-2">
                  <input
                    id="domain-expiry"
                    type="date"
                    value={domainDate}
                    onChange={(event) => setDomainDate(event.target.value)}
                    className="focus-ring h-9 w-full rounded-lg border border-ink-200 bg-white px-3 text-xs text-ink-900 dark:border-ink-700 dark:bg-ink-900 dark:text-ink-100"
                  />
                  <Button variant="outline" size="sm" onClick={saveDomain} loading={savingDomain}>
                    Save
                  </Button>
                </div>
                <p className="mt-1.5 text-[10px] leading-4 text-ink-400">Manual dates override automated lookups.</p>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Configuration" />
            <CardBody className="space-y-3 pt-4">
              {[
                ['Client', website.client?.name ?? 'None'],
                ['Timeout', formatMs(website.timeoutMs)],
                ['Expected status', `${website.expectedStatusMin}–${website.expectedStatusMax}`],
                ['Created', formatDate(website.createdAt)],
              ].map(([label, value]) => (
                <div key={label} className="flex items-center justify-between text-xs">
                  <span className="text-ink-400">{label}</span>
                  <span className="font-medium text-ink-700 dark:text-ink-200">{value}</span>
                </div>
              ))}
            </CardBody>
          </Card>
        </div>
      </div>

      <Card className="mt-4">
        <CardHeader title="Incident history" description="Automatic downtime detection from consecutive failed checks" />
        <div className="divide-y divide-ink-100 dark:divide-ink-800/80">
          {data.incidents.length === 0 ? (
            <EmptyState icon={<ShieldCheck className="h-4 w-4" />} title="No incidents" description="This website has not gone down since monitoring began." className="py-8" />
          ) : (
            data.incidents.map((incident) => (
              <div key={incident.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <span className={incident.status === 'open' ? 'h-2 w-2 rounded-full bg-red-500' : 'h-2 w-2 rounded-full bg-ink-300 dark:bg-ink-600'} />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium text-ink-700 dark:text-ink-200">
                    {formatDateTime(incident.startedAt)} {incident.resolvedAt ? `→ ${formatDateTime(incident.resolvedAt)}` : '→ ongoing'}
                  </div>
                  {incident.error && <div className="truncate text-[11px] text-ink-400">{incident.error}</div>}
                </div>
                <Badge tone={incident.status === 'open' ? 'danger' : 'neutral'}>{incident.status === 'open' ? 'Open' : formatDuration(incident.durationSeconds)}</Badge>
                {incident.acknowledgedAt && <Badge tone="info">Acknowledged</Badge>}
              </div>
            ))
          )}
        </div>
      </Card>

      <EditWebsiteModal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        website={website}
        entitlements={me.entitlements}
        onSaved={async () => {
          detail.refetch();
          await refreshAuth();
        }}
      />
      <ConfirmDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={remove}
        loading={deleting}
        title="Delete this website?"
        description={`${website.name} and all of its monitoring history will be permanently removed.`}
        confirmLabel="Delete website"
      />
      <ConfirmDialog
        open={lookupOpen}
        onClose={() => setLookupOpen(false)}
        onConfirm={lookupDomain}
        loading={lookupBusy}
        title="Replace the manual expiry date?"
        description="An automatic registry lookup will overwrite the date you entered manually."
        confirmLabel="Look up automatically"
      />
    </div>
  );
}

function EditWebsiteModal({
  open,
  onClose,
  website,
  entitlements,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  website: WebsiteDetailResponse['website'];
  entitlements: Entitlements;
  onSaved: () => void;
}) {
  const { success } = useToast();
  const [form, setForm] = useState({
    name: website.name,
    url: website.url,
    intervalMinutes: website.intervalMinutes,
    clientId: website.clientId ?? '',
    enabled: website.enabled,
    timeoutMs: website.timeoutMs,
    expectedStatusMin: website.expectedStatusMin,
    expectedStatusMax: website.expectedStatusMax,
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const clients = useApi<{ clients: ClientRow[] }>(open && entitlements.clients ? '/clients' : null);

  useEffect(() => {
    if (open) {
      setForm({
        name: website.name,
        url: website.url,
        intervalMinutes: website.intervalMinutes,
        clientId: website.clientId ?? '',
        enabled: website.enabled,
        timeoutMs: website.timeoutMs,
        expectedStatusMin: website.expectedStatusMin,
        expectedStatusMax: website.expectedStatusMax,
      });
      setError(null);
    }
  }, [open, website]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await apiClient.patch(`/websites/${website.id}`, {
        name: form.name,
        url: form.url,
        intervalMinutes: form.intervalMinutes,
        clientId: form.clientId || null,
        enabled: form.enabled,
        timeoutMs: form.timeoutMs,
        expectedStatusMin: form.expectedStatusMin,
        expectedStatusMax: form.expectedStatusMax,
      });
      success('Website updated');
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update this website');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Edit website"
      description="Changes to the URL or interval take effect on the next check."
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" form="edit-website-form" loading={saving}>Save changes</Button>
        </>
      }
    >
      <form id="edit-website-form" onSubmit={submit} className="space-y-4">
        {error && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-[13px] text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">{error}</div>}
        <Input label="Website name" required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
        <Input label="URL" required value={form.url} onChange={(event) => setForm({ ...form, url: event.target.value })} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="Check interval" value={form.intervalMinutes} onChange={(event) => setForm({ ...form, intervalMinutes: Number(event.target.value) })}>
            {INTERVALS.filter((value) => value >= entitlements.minIntervalMinutes || value === form.intervalMinutes).map((value) => (
              <option key={value} value={value}>{intervalLabel(value)}</option>
            ))}
          </Select>
          {entitlements.clients ? (
            <Select label="Client" value={form.clientId} onChange={(event) => setForm({ ...form, clientId: event.target.value })}>
              <option value="">No client</option>
              {clients.data?.clients.map((client) => (
                <option key={client.id} value={client.id}>{client.name}</option>
              ))}
            </Select>
          ) : (
            <Input label="Timeout (ms)" type="number" min={2000} max={30000} value={form.timeoutMs} onChange={(event) => setForm({ ...form, timeoutMs: Number(event.target.value) })} />
          )}
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Input label="Timeout (ms)" type="number" min={2000} max={30000} value={form.timeoutMs} onChange={(event) => setForm({ ...form, timeoutMs: Number(event.target.value) })} />
          <Input label="Min status" type="number" min={100} max={599} value={form.expectedStatusMin} onChange={(event) => setForm({ ...form, expectedStatusMin: Number(event.target.value) })} />
          <Input label="Max status" type="number" min={100} max={599} value={form.expectedStatusMax} onChange={(event) => setForm({ ...form, expectedStatusMax: Number(event.target.value) })} />
        </div>
        <div className="rounded-lg border border-ink-200 px-3 py-2.5 dark:border-ink-800">
          <Toggle checked={form.enabled} onChange={(enabled) => setForm({ ...form, enabled })} label="Monitoring enabled" description="Pause to stop checks and alerts without deleting history." />
        </div>
      </form>
    </Modal>
  );
}
