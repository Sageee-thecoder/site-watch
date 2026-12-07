import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BellRing, Check, ChevronLeft, ChevronRight, Clock, TriangleAlert } from 'lucide-react';
import { useApi } from '../lib/hooks';
import { apiClient } from '../lib/api';
import { useToast } from '../lib/toast';
import type { CheckRecord, IncidentRow, WebsiteListItem } from '../lib/types';
import { Badge, Button, Card, EmptyState, ErrorState, Modal, PageHeader, Select, Skeleton, Tabs } from '../components/ui';
import { formatDateTime, formatDuration, formatMs, timeAgo } from '../lib/format';

type StatusFilter = 'all' | 'open' | 'resolved';

interface IncidentDetailResponse {
  incident: IncidentRow;
  checks: CheckRecord[];
}

export function IncidentsPage() {
  const { success, error: toastError } = useToast();
  const [status, setStatus] = useState<StatusFilter>('all');
  const [websiteId, setWebsiteId] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  const [acknowledging, setAcknowledging] = useState(false);

  const params = new URLSearchParams();
  if (status !== 'all') params.set('status', status);
  if (websiteId) params.set('websiteId', websiteId);
  params.set('page', String(page));
  const list = useApi<{ incidents: IncidentRow[]; total: number; page: number; pageSize: number }>(`/incidents?${params.toString()}`, [status, websiteId, page]);
  const websites = useApi<{ websites: WebsiteListItem[] }>('/websites?pageSize=100');
  const detail = useApi<IncidentDetailResponse>(selected ? `/incidents/${selected}` : null);

  const pages = Math.max(1, Math.ceil((list.data?.total ?? 0) / (list.data?.pageSize ?? 25)));

  const acknowledge = async () => {
    if (!selected) return;
    setAcknowledging(true);
    try {
      await apiClient.post(`/incidents/${selected}/acknowledge`);
      success('Incident acknowledged');
      detail.refetch();
      list.refetch();
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Could not acknowledge this incident');
    } finally {
      setAcknowledging(false);
    }
  };

  const openIncident = detail.data?.incident;

  return (
    <div>
      <PageHeader
        title="Incidents"
        description="Downtime detected automatically from consecutive failed checks, with recovery times."
        actions={<Link to="/websites"><Button variant="outline" size="sm">Monitoring settings</Button></Link>}
      />

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs
          tabs={[
            { id: 'all', label: 'All' },
            { id: 'open', label: 'Open' },
            { id: 'resolved', label: 'Resolved' },
          ]}
          value={status}
          onChange={(value) => { setStatus(value); setPage(1); }}
        />
        <div className="w-full sm:w-56">
          <Select
            aria-label="Filter by website"
            value={websiteId}
            onChange={(event) => { setWebsiteId(event.target.value); setPage(1); }}
            className="h-9"
          >
            <option value="">All websites</option>
            {websites.data?.websites.map((website) => (
              <option key={website.id} value={website.id}>{website.name}</option>
            ))}
          </Select>
        </div>
      </div>

      <Card className="overflow-hidden">
        {list.loading && !list.data ? (
          <div className="space-y-3 p-5">{Array.from({ length: 5 }).map((_, index) => <Skeleton key={index} className="h-12" />)}</div>
        ) : list.error ? (
          <div className="p-5"><ErrorState message={list.error} onRetry={list.refetch} /></div>
        ) : list.data?.incidents.length === 0 ? (
          <EmptyState
            icon={<TriangleAlert className="h-5 w-5" />}
            title="No incidents"
            description={status === 'all' ? 'Every monitored website has stayed online so far.' : 'Nothing matches this filter.'}
          />
        ) : (
          <div className="divide-y divide-ink-100 dark:divide-ink-800/80">
            {list.data?.incidents.map((incident) => (
              <button
                key={incident.id}
                onClick={() => setSelected(incident.id)}
                className="flex w-full items-center gap-3 px-5 py-3.5 text-left transition-colors hover:bg-ink-50/70 dark:hover:bg-ink-800/30"
              >
                <span className={incident.status === 'open' ? 'h-2 w-2 shrink-0 rounded-full bg-red-500' : 'h-2 w-2 shrink-0 rounded-full bg-ink-300 dark:bg-ink-600'} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-[13px] font-medium text-ink-800 dark:text-ink-100">{incident.websiteName}</span>
                    {incident.clientName && <span className="hidden truncate text-[11px] text-ink-400 sm:inline">{incident.clientName}</span>}
                  </div>
                  <div className="truncate text-[11px] text-ink-400 dark:text-ink-500">{incident.error ?? 'No response'}</div>
                </div>
                <div className="hidden text-right text-[11px] text-ink-400 md:block">
                  <div>{formatDateTime(incident.startedAt)}</div>
                  <div>{incident.status === 'open' ? 'Ongoing' : formatDuration(incident.durationSeconds)}</div>
                </div>
                <Badge tone={incident.status === 'open' ? 'danger' : 'neutral'}>{incident.status === 'open' ? 'Open' : 'Resolved'}</Badge>
                {incident.acknowledgedAt && <Check className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" aria-label="Acknowledged" />}
              </button>
            ))}
          </div>
        )}
      </Card>

      {pages > 1 && (
        <div className="mt-4 flex items-center justify-between text-xs text-ink-400">
          <span>Page {page} of {pages}</span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((value) => value - 1)} icon={<ChevronLeft className="h-3.5 w-3.5" />}>Previous</Button>
            <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage((value) => value + 1)}>Next <ChevronRight className="h-3.5 w-3.5" /></Button>
          </div>
        </div>
      )}

      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title="Incident details"
        size="lg"
        footer={
          <>
            <Button variant="outline" onClick={() => setSelected(null)}>Close</Button>
            {openIncident && !openIncident.acknowledgedAt && (
              <Button onClick={acknowledge} loading={acknowledging} icon={!acknowledging ? <BellRing className="h-4 w-4" /> : undefined}>Acknowledge</Button>
            )}
          </>
        }
      >
        {detail.loading && !detail.data ? (
          <div className="space-y-3"><Skeleton className="h-16" /><Skeleton className="h-32" /></div>
        ) : detail.error ? (
          <ErrorState message={detail.error} onRetry={detail.refetch} />
        ) : openIncident ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={openIncident.status === 'open' ? 'danger' : 'neutral'}>{openIncident.status === 'open' ? 'Open incident' : 'Resolved'}</Badge>
              {openIncident.acknowledgedAt && <Badge tone="info">Acknowledged {timeAgo(openIncident.acknowledgedAt)}</Badge>}
              <Link to={`/websites/${openIncident.websiteId}`} onClick={() => setSelected(null)} className="text-xs font-medium text-brand-700 hover:underline dark:text-brand-400">
                {openIncident.websiteName}
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-ink-200 p-3 text-xs dark:border-ink-800">
              <div><div className="text-ink-400">Started</div><div className="mt-0.5 font-medium text-ink-700 dark:text-ink-200">{formatDateTime(openIncident.startedAt)}</div></div>
              <div><div className="text-ink-400">Recovered</div><div className="mt-0.5 font-medium text-ink-700 dark:text-ink-200">{openIncident.resolvedAt ? formatDateTime(openIncident.resolvedAt) : 'Not yet'}</div></div>
              <div><div className="text-ink-400">Duration</div><div className="mt-0.5 font-medium text-ink-700 dark:text-ink-200">{openIncident.status === 'open' ? formatDuration((Date.now() - new Date(openIncident.startedAt).getTime()) / 1000) : formatDuration(openIncident.durationSeconds)}</div></div>
              <div><div className="text-ink-400">Cause</div><div className="mt-0.5 font-medium text-ink-700 dark:text-ink-200">{openIncident.cause}</div></div>
            </div>
            {openIncident.error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">{openIncident.error}</div>
            )}
            <div>
              <div className="mb-2 flex items-center gap-2 text-xs font-medium text-ink-600 dark:text-ink-300"><Clock className="h-3.5 w-3.5" /> Checks around this incident</div>
              <div className="max-h-56 divide-y divide-ink-100 overflow-y-auto rounded-lg border border-ink-200 dark:divide-ink-800 dark:border-ink-800">
                {detail.data?.checks.length ? detail.data.checks.map((check, index) => (
                  <div key={`${check.checkedAt}-${index}`} className="flex items-center gap-2 px-3 py-2 text-[11px]">
                    <span className={check.ok ? 'h-1.5 w-1.5 rounded-full bg-brand-500' : 'h-1.5 w-1.5 rounded-full bg-red-500'} />
                    <span className="flex-1 text-ink-500 dark:text-ink-400">{formatDateTime(check.checkedAt)}</span>
                    <span className="tabular-nums text-ink-400">{check.statusCode ?? 'ERR'}</span>
                    <span className="w-14 text-right tabular-nums text-ink-400">{formatMs(check.responseMs)}</span>
                  </div>
                )) : <div className="px-3 py-4 text-center text-xs text-ink-400">No raw checks available for this period.</div>}
              </div>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
