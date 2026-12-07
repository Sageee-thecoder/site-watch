import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowUpRight,
  Bell,
  CalendarClock,
  ChevronRight,
  Globe2,
  LockKeyhole,
  Plus,
  RefreshCw,
  ShieldCheck,
  Timer,
  TriangleAlert,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { useApi } from '../lib/hooks';
import type { DashboardResponse } from '../lib/types';
import {
  AreaChart,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  ErrorState,
  PageHeader,
  Skeleton,
  StatusBadge,
  StatusDot,
} from '../components/ui';
import { WebsiteFormModal } from '../components/WebsiteFormModal';
import { formatDuration, formatMs, formatPercent, timeAgo } from '../lib/format';
import { cn } from '../lib/cn';

function StatCard({
  label,
  value,
  detail,
  icon: Icon,
  tone = 'default',
}: {
  label: string;
  value: string;
  detail: string;
  icon: typeof Globe2;
  tone?: 'default' | 'good' | 'bad';
}) {
  return (
    <Card className="relative overflow-hidden p-5">
      <div className="flex items-start justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-400 dark:text-ink-500">{label}</span>
        <Icon
          className={cn(
            'h-4 w-4',
            tone === 'bad' ? 'text-red-500' : tone === 'good' ? 'text-brand-600 dark:text-brand-400' : 'text-ink-300 dark:text-ink-600',
          )}
          strokeWidth={1.8}
        />
      </div>
      <div className="mt-3 text-[26px] font-semibold leading-none tracking-[-0.04em] text-ink-900 tabular-nums dark:text-white">{value}</div>
      <div className="mt-2 text-[11px] text-ink-400 dark:text-ink-500">{detail}</div>
    </Card>
  );
}

function UptimeMeter({ value }: { value: number | null }) {
  const color = value === null ? 'bg-ink-200 dark:bg-ink-700' : value >= 99.9 ? 'bg-brand-500' : value >= 99 ? 'bg-amber-400' : 'bg-red-500';
  return (
    <div className="flex items-center gap-2">
      <div className="h-1 w-14 overflow-hidden rounded-full bg-ink-100 dark:bg-ink-800">
        <div className={cn('h-full rounded-full', color)} style={{ width: `${Math.max(2, value ?? 0)}%` }} />
      </div>
      <span className="text-xs tabular-nums text-ink-600 dark:text-ink-300">{formatPercent(value)}</span>
    </div>
  );
}

export function DashboardPage() {
  const { me } = useAuth();
  const dashboard = useApi<DashboardResponse>('/dashboard');
  const [addOpen, setAddOpen] = useState(false);
  if (!me) return null;

  const data = dashboard.data;
  const stats = data?.stats;
  const trend = data?.responseTrend.map((point) => ({
    label: new Date(point.bucket).toLocaleTimeString(undefined, { hour: 'numeric' }),
    value: point.avgResponseMs,
  })) ?? [];

  return (
    <div>
      <PageHeader
        eyebrow={new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}
        title={`Overview`}
        description={`Welcome back, ${me.user.name.split(' ')[0]}. Here's how your clients' sites are doing.`}
        actions={
          <>
            <Button variant="outline" size="sm" icon={<RefreshCw className={cn('h-3.5 w-3.5', dashboard.loading && 'animate-spin')} />} onClick={dashboard.refetch}>
              Refresh
            </Button>
            <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setAddOpen(true)}>
              Add website
            </Button>
          </>
        }
      />

      {dashboard.error && !data ? (
        <ErrorState message={dashboard.error} onRetry={dashboard.refetch} />
      ) : (
        <>
          {stats && stats.down > 0 && (
            <Link
              to="/websites"
              className="mb-5 flex items-center gap-3 rounded-xl border border-red-200/80 bg-red-50 px-4 py-3 text-sm text-red-800 transition hover:bg-red-100/70 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200 dark:hover:bg-red-950/60"
            >
              <TriangleAlert className="h-4 w-4 shrink-0" />
              <span className="flex-1">
                <strong className="font-semibold">{stats.down}</strong> website{stats.down === 1 ? ' is' : 's are'} currently down. Investigate before your clients notice.
              </span>
              <ArrowUpRight className="h-4 w-4 shrink-0 opacity-60" />
            </Link>
          )}

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
            {!stats ? (
              Array.from({ length: 4 }).map((_, index) => <Skeleton key={index} className="h-[118px] rounded-xl" />)
            ) : (
              <>
                <StatCard label="Monitored" value={String(stats.websites)} detail={`${stats.paused} paused · ${stats.unknown} pending`} icon={Globe2} />
                <StatCard label="Operational" value={String(stats.operational)} detail="Responding normally" icon={ShieldCheck} tone="good" />
                <StatCard label="Experiencing downtime" value={String(stats.down)} detail={stats.down ? 'Needs attention' : 'All clear'} icon={TriangleAlert} tone={stats.down ? 'bad' : 'default'} />
                <StatCard
                  label="Avg uptime · 30d"
                  value={formatPercent(stats.uptime30d)}
                  detail={stats.avgResponseMs24h !== null ? `${formatMs(stats.avgResponseMs24h)} avg response · 24h` : 'Collecting data'}
                  icon={Activity}
                />
              </>
            )}
          </div>

          {data && data.websites.length === 0 ? (
            <Card className="mt-5 overflow-hidden">
              <div className="relative px-6 py-12 sm:px-12">
                <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(16,185,129,0.07),transparent_55%)]" />
                <div className="relative max-w-xl">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-brand-200 bg-brand-50 text-brand-700 dark:border-brand-900 dark:bg-brand-950/40 dark:text-brand-400">
                    <Globe2 className="h-5 w-5" />
                  </div>
                  <h2 className="mt-5 text-lg font-semibold tracking-[-0.02em] text-ink-900 dark:text-white">Add your first website</h2>
                  <p className="mt-1.5 text-sm leading-6 text-ink-400 dark:text-ink-500">
                    SiteWatch checks it on a real schedule, records every response, and tells you the moment something breaks.
                  </p>
                  <div className="mt-6 grid gap-3 sm:grid-cols-3">
                    {[
                      { step: '1', title: 'Add a URL', body: 'Any public http/https site.' },
                      { step: '2', title: 'We check it', body: 'Uptime, response time, SSL.' },
                      { step: '3', title: 'You get alerts', body: 'Before your client calls.' },
                    ].map((item) => (
                      <div key={item.step} className="rounded-lg border border-ink-200/80 bg-white/70 p-3 dark:border-ink-800 dark:bg-ink-900/40">
                        <div className="flex h-5 w-5 items-center justify-center rounded-full bg-ink-900 text-[10px] font-semibold text-white dark:bg-ink-100 dark:text-ink-900">{item.step}</div>
                        <div className="mt-2 text-[13px] font-medium text-ink-800 dark:text-ink-100">{item.title}</div>
                        <div className="mt-0.5 text-[11px] leading-4 text-ink-400 dark:text-ink-500">{item.body}</div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-6 flex flex-wrap items-center gap-3">
                    <Button icon={<Plus className="h-4 w-4" />} onClick={() => setAddOpen(true)}>
                      Add your first website
                    </Button>
                    <span className="text-xs text-ink-400 dark:text-ink-500">
                      {me.entitlements.planName} plan · up to {me.entitlements.maxWebsites} websites
                    </span>
                  </div>
                </div>
              </div>
            </Card>
          ) : (
            <div className="mt-5 grid grid-cols-1 gap-4 xl:grid-cols-3">
              <div className="space-y-4 xl:col-span-2">
                <Card>
                  <CardHeader
                    title="Response time"
                    description="Average HTTP response across all websites · last 24 hours"
                    action={
                      <Badge tone="neutral">
                        <Timer className="h-3 w-3" /> {formatMs(stats?.avgResponseMs24h)}
                      </Badge>
                    }
                  />
                  <CardBody className="pt-4">
                    {dashboard.loading && !data ? <Skeleton className="h-[200px]" /> : <AreaChart data={trend} height={200} />}
                  </CardBody>
                </Card>

                <Card>
                  <CardHeader
                    title="Websites"
                    description="Current state and 30-day uptime"
                    action={
                      <Link to="/websites" className="text-xs font-medium text-brand-700 hover:underline dark:text-brand-400">
                        View all
                      </Link>
                    }
                  />
                  <div className="divide-y divide-ink-100 dark:divide-ink-800/80">
                    {data?.websites.slice(0, 7).map((website) => (
                      <Link
                        key={website.id}
                        to={`/websites/${website.id}`}
                        className="group flex items-center gap-3 px-5 py-3 transition-colors hover:bg-ink-50/70 dark:hover:bg-ink-800/30"
                      >
                        <StatusDot status={website.status} ping />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-[13px] font-medium text-ink-800 dark:text-ink-100">{website.name}</span>
                            {website.clientName && <span className="hidden truncate text-[11px] text-ink-400 sm:inline">{website.clientName}</span>}
                          </div>
                          <div className="truncate text-[11px] text-ink-400 dark:text-ink-500">{website.url.replace(/^https?:\/\//, '')}</div>
                        </div>
                        <div className="hidden w-32 sm:block">
                          <UptimeMeter value={website.uptime30d} />
                        </div>
                        <div className="hidden w-16 text-right text-xs tabular-nums text-ink-500 dark:text-ink-400 md:block">{formatMs(website.lastResponseMs)}</div>
                        <div className="hidden w-20 text-right text-[11px] text-ink-400 lg:block">{timeAgo(website.lastCheckedAt)}</div>
                        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-300 transition group-hover:text-ink-500 dark:text-ink-600" />
                      </Link>
                    ))}
                    {data?.websites.length === 0 && <EmptyState title="No websites yet" className="py-10" />}
                  </div>
                </Card>
              </div>

              <div className="space-y-4">
                <Card>
                  <CardHeader
                    title="Recent incidents"
                    action={
                      <Link to="/incidents" className="text-xs font-medium text-brand-700 hover:underline dark:text-brand-400">
                        All
                      </Link>
                    }
                  />
                  <div className="divide-y divide-ink-100 dark:divide-ink-800/80">
                    {data?.recentIncidents.length ? (
                      data.recentIncidents.map((incident) => (
                        <div key={incident.id} className="flex items-start gap-3 px-5 py-3">
                          <span className={incident.status === 'open' ? 'mt-1.5 h-2 w-2 shrink-0 rounded-full bg-red-500' : 'mt-1.5 h-2 w-2 shrink-0 rounded-full bg-ink-300 dark:bg-ink-600'} />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-[13px] font-medium text-ink-800 dark:text-ink-100">{incident.websiteName}</div>
                            <div className="mt-0.5 flex items-center gap-2 text-[11px] text-ink-400">
                              <span>{timeAgo(incident.startedAt)}</span>
                              <span>·</span>
                              <span>{incident.status === 'open' ? 'Ongoing' : formatDuration(incident.durationSeconds)}</span>
                            </div>
                          </div>
                          <Badge tone={incident.status === 'open' ? 'danger' : 'neutral'}>{incident.status === 'open' ? 'Open' : 'Resolved'}</Badge>
                        </div>
                      ))
                    ) : (
                      <EmptyState icon={<ShieldCheck className="h-4 w-4" />} title="No incidents" description="Nothing has gone down recently." className="py-8" />
                    )}
                  </div>
                </Card>

                <Card>
                  <CardHeader title="Expiring soon" description="SSL certificates and domains" />
                  <div className="divide-y divide-ink-100 dark:divide-ink-800/80">
                    {data?.expirations.length ? (
                      data.expirations.slice(0, 6).map((item) => (
                        <Link key={`${item.websiteId}-${item.kind}`} to={`/websites/${item.websiteId}`} className="flex items-center gap-3 px-5 py-2.5 hover:bg-ink-50/70 dark:hover:bg-ink-800/30">
                          {item.kind === 'ssl' ? <LockKeyhole className="h-3.5 w-3.5 text-ink-400" /> : <CalendarClock className="h-3.5 w-3.5 text-ink-400" />}
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-medium text-ink-700 dark:text-ink-200">{item.websiteName}</div>
                            <div className="text-[10px] uppercase tracking-wide text-ink-400">{item.kind === 'ssl' ? 'SSL certificate' : 'Domain'}</div>
                          </div>
                          <Badge tone={item.daysLeft < 0 ? 'danger' : item.daysLeft <= 7 ? 'danger' : item.daysLeft <= 14 ? 'warning' : 'neutral'}>
                            {item.daysLeft < 0 ? 'Expired' : `${item.daysLeft}d`}
                          </Badge>
                        </Link>
                      ))
                    ) : (
                      <div className="px-5 py-6 text-center text-xs text-ink-400 dark:text-ink-500">Nothing expiring in the next 30 days.</div>
                    )}
                  </div>
                </Card>

                <Card>
                  <CardHeader
                    title="Notifications"
                    action={
                      <Link to="/notifications" className="text-xs font-medium text-brand-700 hover:underline dark:text-brand-400">
                        Inbox
                      </Link>
                    }
                  />
                  <div className="divide-y divide-ink-100 dark:divide-ink-800/80">
                    {data?.recentNotifications.length ? (
                      data.recentNotifications.map((notification) => (
                        <Link key={notification.id} to="/notifications" className="flex items-start gap-3 px-5 py-2.5 hover:bg-ink-50/70 dark:hover:bg-ink-800/30">
                          <Bell className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-400" />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs text-ink-700 dark:text-ink-200">{notification.subject}</div>
                            <div className="text-[10px] text-ink-400">{timeAgo(notification.createdAt)}</div>
                          </div>
                          {!notification.readAt && <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-500" />}
                        </Link>
                      ))
                    ) : (
                      <div className="px-5 py-6 text-center text-xs text-ink-400 dark:text-ink-500">No notifications yet.</div>
                    )}
                  </div>
                </Card>
              </div>
            </div>
          )}
        </>
      )}

      <WebsiteFormModal open={addOpen} onClose={() => setAddOpen(false)} onCreated={() => dashboard.refetch()} entitlements={me.entitlements} />
    </div>
  );
}
