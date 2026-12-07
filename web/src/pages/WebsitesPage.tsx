import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Globe2, LockKeyhole, Plus, Search } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { useApi } from '../lib/hooks';
import type { ClientRow, WebsiteListItem, WebsiteStatus } from '../lib/types';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  PageHeader,
  Select,
  Skeleton,
  StatusBadge,
  StatusDot,
  Tabs,
} from '../components/ui';
import { WebsiteFormModal } from '../components/WebsiteFormModal';
import { formatMs, formatPercent, timeAgo } from '../lib/format';
import { cn } from '../lib/cn';

type StatusFilter = 'all' | 'up' | 'down' | 'paused';

const statusTabs: Array<{ id: StatusFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'up', label: 'Operational' },
  { id: 'down', label: 'Down' },
  { id: 'paused', label: 'Paused' },
];

function UptimeBar({ value }: { value: number | null }) {
  const color = value === null ? 'bg-ink-200 dark:bg-ink-700' : value >= 99.9 ? 'bg-brand-500' : value >= 99 ? 'bg-amber-400' : 'bg-red-500';
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-ink-100 dark:bg-ink-800">
        <div className={cn('h-full rounded-full', color)} style={{ width: `${Math.max(3, value ?? 0)}%` }} />
      </div>
      <span className="text-xs tabular-nums text-ink-600 dark:text-ink-300">{formatPercent(value)}</span>
    </div>
  );
}

function SslIndicator({ website }: { website: WebsiteListItem }) {
  const { valid, expiresAt } = website.ssl;
  if (valid === null) return <span className="text-[11px] text-ink-400">No SSL data</span>;
  const days = expiresAt ? Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 86_400_000) : null;
  return (
    <span className={cn('inline-flex items-center gap-1 text-[11px]', valid && (days === null || days > 14) ? 'text-brand-700 dark:text-brand-400' : valid ? 'text-amber-600 dark:text-amber-400' : 'text-red-600 dark:text-red-400')}>
      <LockKeyhole className="h-3 w-3" />
      {valid ? (days !== null ? `${days}d` : 'Valid') : 'Issue'}
    </span>
  );
}

export function WebsitesPage() {
  const { me } = useAuth();
  const [addOpen, setAddOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [clientId, setClientId] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(search), 300);
    return () => window.clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    setPage(1);
  }, [debounced, status, clientId]);

  const params = new URLSearchParams();
  if (debounced) params.set('search', debounced);
  if (status !== 'all') params.set('status', status);
  if (clientId) params.set('clientId', clientId);
  params.set('page', String(page));
  const list = useApi<{ websites: WebsiteListItem[]; total: number; page: number; pageSize: number }>(
    me ? `/websites?${params.toString()}` : null,
    [debounced, status, clientId, page],
  );
  const clients = useApi<{ clients: ClientRow[] }>(me?.entitlements.clients ? '/clients' : null);
  if (!me) return null;

  const total = list.data?.total ?? 0;
  const pageSize = list.data?.pageSize ?? 50;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const hasFilters = Boolean(debounced) || status !== 'all' || Boolean(clientId);

  return (
    <div>
      <PageHeader
        title="Websites"
        description="Every site you monitor, its current health and the history behind it."
        actions={
          <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setAddOpen(true)}>
            Add website
          </Button>
        }
      />

      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <Tabs tabs={statusTabs} value={status} onChange={setStatus} />
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="w-full sm:w-64">
            <Input
              aria-label="Search websites"
              placeholder="Search name or URL…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              leading={<Search className="h-4 w-4" />}
              className="h-9"
            />
          </div>
          {me.entitlements.clients && (
            <div className="w-full sm:w-48">
              <Select aria-label="Filter by client" value={clientId} onChange={(event) => setClientId(event.target.value)} className="h-9">
                <option value="">All clients</option>
                {clients.data?.clients.map((client) => (
                  <option key={client.id} value={client.id}>
                    {client.name}
                  </option>
                ))}
              </Select>
            </div>
          )}
        </div>
      </div>

      <Card className="overflow-hidden">
        {list.loading && !list.data ? (
          <div className="space-y-3 p-5">
            {Array.from({ length: 5 }).map((_, index) => (
              <Skeleton key={index} className="h-12" />
            ))}
          </div>
        ) : list.error ? (
          <div className="p-5">
            <ErrorState message={list.error} onRetry={list.refetch} />
          </div>
        ) : list.data?.websites.length === 0 ? (
          <EmptyState
            icon={<Globe2 className="h-5 w-5" />}
            title={hasFilters ? 'No websites match those filters' : 'No websites yet'}
            description={hasFilters ? 'Try clearing the search or filters.' : 'Add the first site you want to keep an eye on.'}
            action={
              hasFilters ? (
                <Button variant="outline" size="sm" onClick={() => { setSearch(''); setDebounced(''); setStatus('all'); setClientId(''); }}>
                  Clear filters
                </Button>
              ) : (
                <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setAddOpen(true)}>
                  Add website
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="hidden grid-cols-[minmax(0,1.6fr)_100px_minmax(0,1fr)_80px_70px_90px_24px] items-center gap-3 border-b border-ink-100 px-5 py-2.5 md:grid dark:border-ink-800">
              <span className="table-heading">Website</span>
              <span className="table-heading">Status</span>
              <span className="table-heading">Uptime · 30d</span>
              <span className="table-heading text-right">Response</span>
              <span className="table-heading text-right">SSL</span>
              <span className="table-heading text-right">Last check</span>
              <span />
            </div>
            <div className="divide-y divide-ink-100 dark:divide-ink-800/80">
              {list.data?.websites.map((website) => (
                <Link
                  key={website.id}
                  to={`/websites/${website.id}`}
                  className="group relative block px-5 py-3.5 transition-colors hover:bg-ink-50/70 dark:hover:bg-ink-800/30 md:grid md:grid-cols-[minmax(0,1.6fr)_100px_minmax(0,1fr)_80px_70px_90px_24px] md:items-center md:gap-3"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border', website.status === 'down' ? 'border-red-200 bg-red-50 text-red-600 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400' : 'border-ink-200 bg-white text-ink-400 dark:border-ink-700 dark:bg-ink-900')}>
                      <Globe2 className="h-4 w-4" strokeWidth={1.8} />
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-[13px] font-medium text-ink-800 dark:text-ink-100">{website.name}</span>
                        {website.clientName && <Badge className="hidden lg:inline-flex">{website.clientName}</Badge>}
                      </div>
                      <div className="truncate text-[11px] text-ink-400 dark:text-ink-500">{website.url.replace(/^https?:\/\//, '')}</div>
                    </div>
                  </div>
                  <div className="mt-2 flex items-center gap-2 md:mt-0">
                    <StatusBadge status={website.status as WebsiteStatus} />
                  </div>
                  <div className="mt-2 md:mt-0">
                    <UptimeBar value={website.uptime30d} />
                  </div>
                  <div className="mt-2 text-xs tabular-nums text-ink-500 dark:text-ink-400 md:mt-0 md:text-right">{formatMs(website.lastResponseMs)}</div>
                  <div className="mt-2 md:mt-0 md:text-right">
                    <SslIndicator website={website} />
                  </div>
                  <div className="mt-2 text-[11px] text-ink-400 md:mt-0 md:text-right">{timeAgo(website.lastCheckedAt)}</div>
                  <ChevronRight className="absolute right-5 top-1/2 hidden h-3.5 w-3.5 -translate-y-1/2 text-ink-300 transition group-hover:text-ink-500 dark:text-ink-600 md:block" />
                </Link>
              ))}
            </div>
          </>
        )}
      </Card>

      {pages > 1 && (
        <div className="mt-4 flex items-center justify-between text-xs text-ink-400">
          <span>
            Page {page} of {pages} · {total} website{total === 1 ? '' : 's'}
          </span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((value) => value - 1)} icon={<ChevronLeft className="h-3.5 w-3.5" />}>
              Previous
            </Button>
            <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage((value) => value + 1)}>
              Next <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      )}

      <WebsiteFormModal open={addOpen} onClose={() => setAddOpen(false)} onCreated={() => list.refetch()} entitlements={me.entitlements} />
    </div>
  );
}
