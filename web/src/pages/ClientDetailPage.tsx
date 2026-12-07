import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarDays, Download, FileText, Globe2, Mail, Pencil, Phone, Plus, Trash2, TriangleAlert, Users } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { useApi } from '../lib/hooks';
import { apiClient } from '../lib/api';
import { useToast } from '../lib/toast';
import type { ClientRow } from '../lib/types';
import { Badge, Button, Card, CardBody, CardHeader, ConfirmDialog, EmptyState, ErrorState, Modal, PageHeader, Skeleton, StatusBadge } from '../components/ui';
import { ClientFormModal } from '../components/ClientFormModal';
import { UpgradeNotice } from '../components/UpgradeNotice';
import { formatBytes, formatDate, formatDateTime, formatDuration, formatMs, formatPercent, monthLabel, previousMonth, timeAgo } from '../lib/format';

interface ClientDetailResponse {
  client: ClientRow;
  uptime30d: number | null;
  websites: Array<{
    id: string;
    name: string;
    url: string;
    enabled: boolean;
    status: 'up' | 'down' | 'unknown' | 'paused';
    lastCheckedAt: string | null;
    lastResponseMs: number | null;
    sslValid: boolean | null;
    sslExpiresAt: string | null;
    domainExpiresAt: string | null;
  }>;
  incidents: Array<{
    id: string;
    websiteId: string;
    websiteName: string;
    status: 'open' | 'resolved';
    startedAt: string;
    resolvedAt: string | null;
    durationSeconds: number | null;
    error: string | null;
  }>;
  reports: Array<{ id: string; periodStart: string; periodEnd: string; status: string; createdAt: string; fileSize: number | null }>;
}

function monthOf(value: string): string {
  return new Date(value).toISOString().slice(0, 7);
}

export function ClientDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { me } = useAuth();
  const { success, error: toastError } = useToast();
  const navigate = useNavigate();
  const detail = useApi<ClientDetailResponse>(id ? `/clients/${id}` : null);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [month, setMonth] = useState(previousMonth());
  const [generating, setGenerating] = useState(false);

  if (!me) return null;

  if (!me.entitlements.clients) {
    return (
      <div>
        <PageHeader title="Client" />
        <UpgradeNotice
          title="Client management is a Professional feature"
          description="Upgrade to group websites by client and unlock client-level reports."
          features={['Group websites under clients', 'Client uptime and incident history', 'Client-specific PDF reports']}
          icon={<Users className="h-5 w-5" />}
        />
      </div>
    );
  }

  if (detail.loading && !detail.data) {
    return (
      <div>
        <Skeleton className="h-6 w-40" />
        <Skeleton className="mt-6 h-28 w-full" />
        <div className="mt-4 grid gap-4 lg:grid-cols-3">
          <Skeleton className="h-64 lg:col-span-2" />
          <Skeleton className="h-64" />
        </div>
      </div>
    );
  }
  if (detail.error || !detail.data) {
    return (
      <div>
        <Link to="/clients" className="mb-4 inline-flex items-center gap-1.5 text-xs text-ink-400 hover:text-ink-700 dark:hover:text-ink-200">
          <ArrowLeft className="h-3.5 w-3.5" /> Clients
        </Link>
        <ErrorState message={detail.error ?? 'Client not found'} onRetry={detail.refetch} />
      </div>
    );
  }

  const { client, websites, incidents, reports, uptime30d } = detail.data;
  const openIncidents = incidents.filter((incident) => incident.status === 'open').length;

  const remove = async () => {
    setDeleting(true);
    try {
      await apiClient.delete(`/clients/${client.id}`);
      success('Client deleted');
      navigate('/clients');
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Could not delete this client');
      setDeleting(false);
    }
  };

  const generate = async () => {
    setGenerating(true);
    try {
      await apiClient.post('/reports', { month, clientId: client.id });
      success('Report queued. It will appear here when ready.');
      setReportOpen(false);
      window.setTimeout(() => detail.refetch(), 4000);
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Could not queue the report');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div>
      <Link to="/clients" className="mb-4 inline-flex items-center gap-1.5 text-xs text-ink-400 hover:text-ink-700 dark:hover:text-ink-200">
        <ArrowLeft className="h-3.5 w-3.5" /> Clients
      </Link>

      <PageHeader
        title={client.name}
        description={client.company ?? client.contactName ?? 'Client workspace'}
        actions={
          <>
            <Button variant="outline" size="sm" icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => setEditOpen(true)}>Edit</Button>
            <Button variant="ghost" size="sm" className="text-red-600 hover:bg-red-50 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-950/40" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => setDeleteOpen(true)}>Delete</Button>
            {me.entitlements.pdfReports ? (
              <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setReportOpen(true)}>Generate report</Button>
            ) : (
              <Link to="/billing"><Button variant="outline" size="sm" icon={<FileText className="h-3.5 w-3.5" />}>Unlock reports</Button></Link>
            )}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Card className="p-4">
          <div className="text-[10px] font-semibold uppercase tracking-[0.09em] text-ink-400">Uptime · 30 days</div>
          <div className="mt-2 text-2xl font-semibold tracking-[-0.04em] text-ink-900 tabular-nums dark:text-white">{formatPercent(uptime30d)}</div>
          <div className="mt-1 text-[11px] text-ink-400">Across this client&apos;s websites</div>
        </Card>
        <Card className="p-4">
          <div className="text-[10px] font-semibold uppercase tracking-[0.09em] text-ink-400">Websites</div>
          <div className="mt-2 text-2xl font-semibold tracking-[-0.04em] text-ink-900 tabular-nums dark:text-white">{websites.length}</div>
          <div className="mt-1 text-[11px] text-ink-400">{websites.filter((w) => w.enabled).length} actively monitored</div>
        </Card>
        <Card className="col-span-2 p-4 lg:col-span-1">
          <div className="text-[10px] font-semibold uppercase tracking-[0.09em] text-ink-400">Open incidents</div>
          <div className={`mt-2 text-2xl font-semibold tracking-[-0.04em] tabular-nums ${openIncidents ? 'text-red-600 dark:text-red-400' : 'text-ink-900 dark:text-white'}`}>{openIncidents}</div>
          <div className="mt-1 text-[11px] text-ink-400">{incidents.length} total recorded</div>
        </Card>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Card>
            <CardHeader title="Websites" description="Sites grouped under this client" action={<Link to="/websites" className="text-xs font-medium text-brand-700 hover:underline dark:text-brand-400">Manage</Link>} />
            <div className="divide-y divide-ink-100 dark:divide-ink-800/80">
              {websites.length === 0 ? (
                <EmptyState icon={<Globe2 className="h-4 w-4" />} title="No websites assigned" description="Assign this client to a website when adding or editing it." className="py-8" />
              ) : (
                websites.map((website) => (
                  <Link key={website.id} to={`/websites/${website.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-ink-50/70 dark:hover:bg-ink-800/30">
                    <Globe2 className="h-4 w-4 shrink-0 text-ink-400" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium text-ink-800 dark:text-ink-100">{website.name}</div>
                      <div className="truncate text-[11px] text-ink-400">{website.url.replace(/^https?:\/\//, '')}</div>
                    </div>
                    <div className="hidden text-right text-[11px] text-ink-400 sm:block">
                      <div>{formatMs(website.lastResponseMs)}</div>
                      <div>{timeAgo(website.lastCheckedAt)}</div>
                    </div>
                    <StatusBadge status={website.status} />
                  </Link>
                ))
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title="Incident history" action={<Link to="/incidents" className="text-xs font-medium text-brand-700 hover:underline dark:text-brand-400">All incidents</Link>} />
            <div className="divide-y divide-ink-100 dark:divide-ink-800/80">
              {incidents.length === 0 ? (
                <div className="px-5 py-8 text-center text-xs text-ink-400">No incidents recorded for this client.</div>
              ) : (
                incidents.map((incident) => (
                  <div key={incident.id} className="flex items-center gap-3 px-5 py-3">
                    <span className={incident.status === 'open' ? 'h-2 w-2 shrink-0 rounded-full bg-red-500' : 'h-2 w-2 shrink-0 rounded-full bg-ink-300 dark:bg-ink-600'} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-medium text-ink-700 dark:text-ink-200">{incident.websiteName}</div>
                      <div className="truncate text-[11px] text-ink-400">{formatDateTime(incident.startedAt)} {incident.error ? `· ${incident.error}` : ''}</div>
                    </div>
                    <Badge tone={incident.status === 'open' ? 'danger' : 'neutral'}>{incident.status === 'open' ? 'Open' : formatDuration(incident.durationSeconds)}</Badge>
                  </div>
                ))
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title="Maintenance reports" description="Monthly PDFs generated for this client" />
            <div className="divide-y divide-ink-100 dark:divide-ink-800/80">
              {reports.length === 0 ? (
                <EmptyState icon={<FileText className="h-4 w-4" />} title="No reports yet" description={me.entitlements.pdfReports ? 'Generate this month’s maintenance report to share with your client.' : 'PDF reports are available on the Professional plan.'} className="py-8" />
              ) : (
                reports.map((report) => (
                  <div key={report.id} className="flex items-center gap-3 px-5 py-3">
                    <FileText className="h-4 w-4 shrink-0 text-ink-400" />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-ink-700 dark:text-ink-200">{monthLabel(monthOf(report.periodStart))}</div>
                      <div className="text-[11px] text-ink-400">{formatBytes(report.fileSize)} · created {formatDate(report.createdAt)}</div>
                    </div>
                    <Badge tone={report.status === 'ready' ? 'success' : report.status === 'failed' ? 'danger' : 'warning'}>{report.status}</Badge>
                    {report.status === 'ready' && (
                      <a
                        href={`/api/reports/${report.id}/download`}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-ink-200 px-2.5 text-xs font-medium text-ink-600 hover:bg-ink-50 dark:border-ink-700 dark:text-ink-300 dark:hover:bg-ink-800"
                      >
                        <Download className="h-3.5 w-3.5" /> PDF
                      </a>
                    )}
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Contact" />
            <CardBody className="space-y-3 pt-4 text-xs">
              <div className="flex items-start gap-2.5">
                <Users className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-400" />
                <div>
                  <div className="font-medium text-ink-700 dark:text-ink-200">{client.contactName ?? 'No contact person'}</div>
                  <div className="text-ink-400">{client.company ?? 'No company'}</div>
                </div>
              </div>
              <div className="flex items-center gap-2.5">
                <Mail className="h-3.5 w-3.5 shrink-0 text-ink-400" />
                {client.email ? <a href={`mailto:${client.email}`} className="text-ink-600 hover:text-brand-700 dark:text-ink-300 dark:hover:text-brand-400">{client.email}</a> : <span className="text-ink-400">No email</span>}
              </div>
              <div className="flex items-center gap-2.5">
                <Phone className="h-3.5 w-3.5 shrink-0 text-ink-400" />
                {client.phone ? <a href={`tel:${client.phone}`} className="text-ink-600 hover:text-brand-700 dark:text-ink-300 dark:hover:text-brand-400">{client.phone}</a> : <span className="text-ink-400">No phone</span>}
              </div>
              <div className="flex items-center gap-2.5">
                <CalendarDays className="h-3.5 w-3.5 shrink-0 text-ink-400" />
                <span className="text-ink-400">Client since {formatDate(client.createdAt)}</span>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Notes" />
            <CardBody className="pt-4">
              <p className="whitespace-pre-wrap text-xs leading-5 text-ink-500 dark:text-ink-400">{client.notes || 'No notes for this client yet.'}</p>
            </CardBody>
          </Card>

          <Card className="border-dashed">
            <CardBody className="pt-5">
              <div className="flex items-start gap-3">
                <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                <div>
                  <div className="text-xs font-medium text-ink-800 dark:text-ink-100">Client-facing pages</div>
                  <p className="mt-1 text-[11px] leading-5 text-ink-400 dark:text-ink-500">
                    Share a branded status page with this client from <Link to="/status-pages" className="link">Status pages</Link>.
                  </p>
                </div>
              </div>
            </CardBody>
          </Card>
        </div>
      </div>

      <ClientFormModal open={editOpen} onClose={() => setEditOpen(false)} client={client} onSaved={() => detail.refetch()} />
      <ConfirmDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={remove}
        loading={deleting}
        title="Delete this client?"
        description={`${client.name} will be removed. Their websites stay monitored but become unassigned.`}
        confirmLabel="Delete client"
      />
      <Modal
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        title="Generate maintenance report"
        description="A real PDF built from this client's monitoring data."
        footer={
          <>
            <Button variant="outline" onClick={() => setReportOpen(false)} disabled={generating}>Cancel</Button>
            <Button onClick={generate} loading={generating} icon={!generating ? <FileText className="h-4 w-4" /> : undefined}>Generate PDF</Button>
          </>
        }
      >
        <div className="space-y-3">
          <label htmlFor="report-month" className="label">Report month</label>
          <input
            id="report-month"
            type="month"
            value={month}
            max={new Date().toISOString().slice(0, 7)}
            onChange={(event) => setMonth(event.target.value)}
            className="focus-ring h-9 w-full rounded-lg border border-ink-200 bg-white px-3 text-sm dark:border-ink-700 dark:bg-ink-900"
          />
          <p className="text-xs leading-5 text-ink-400">
            Includes uptime, incidents, downtime, average response time, SSL and domain status for every website assigned to {client.name}.
          </p>
        </div>
      </Modal>
    </div>
  );
}
