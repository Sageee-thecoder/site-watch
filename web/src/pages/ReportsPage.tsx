import { useEffect, useState } from "react";
import { Download, FileText, Plus, Trash2 } from "lucide-react";
import { useAuth } from "../lib/auth";
import { useApi } from "../lib/hooks";
import { apiClient } from "../lib/api";
import { useToast } from "../lib/toast";
import type { ClientRow, ReportRow } from "../lib/types";
import { Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, Modal, PageHeader, Select, Skeleton } from "../components/ui";
import { UpgradeNotice } from "../components/UpgradeNotice";
import { formatBytes, formatDate, monthLabel, previousMonth, timeAgo } from "../lib/format";

function monthOf(value: string): string {
  return new Date(value).toISOString().slice(0, 7);
}

export function ReportsPage() {
  const { me } = useAuth();
  const { success, error: toastError } = useToast();
  const reports = useApi<{ reports: ReportRow[] }>(me?.entitlements.pdfReports ? "/reports" : null);
  const clients = useApi<{ clients: ClientRow[] }>(me?.entitlements.clients ? "/clients" : null);
  const [generateOpen, setGenerateOpen] = useState(false);
  const [month, setMonth] = useState(previousMonth());
  const [clientId, setClientId] = useState("");
  const [generating, setGenerating] = useState(false);
  const [deleting, setDeleting] = useState<ReportRow | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const pending = reports.data?.reports.some((report) => report.status === "pending" || report.status === "generating") ?? false;
  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(() => reports.refetch(), 3000);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, reports.data]);

  if (!me) return null;
  if (!me.entitlements.pdfReports) {
    return (
      <div>
        <PageHeader title="Reports" description="Professional monthly maintenance reports for your clients." />
        <UpgradeNotice
          title="PDF reports are a Professional feature"
          description="Turn a month of monitoring into a clean, client-ready PDF with uptime, incidents, downtime, response times, SSL and domain status."
          features={[
            "Server-generated PDF, ready to email to clients",
            "Per-client or whole-workspace reports",
            "Downtime, incident and response-time summaries",
            "White-label branding on Agency",
          ]}
          icon={<FileText className="h-5 w-5" />}
        />
      </div>
    );
  }

  const generate = async () => {
    setGenerating(true);
    try {
      await apiClient.post("/reports", { month, clientId: clientId || null });
      success("Report queued. It will appear here as soon as it is generated.");
      setGenerateOpen(false);
      reports.refetch();
    } catch (err) {
      toastError(err instanceof Error ? err.message : "Could not queue this report");
    } finally {
      setGenerating(false);
    }
  };

  const remove = async () => {
    if (!deleting) return;
    setDeleteBusy(true);
    try {
      await apiClient.delete(`/reports/${deleting.id}`);
      success("Report deleted");
      setDeleting(null);
      reports.refetch();
    } catch (err) {
      toastError(err instanceof Error ? err.message : "Could not delete this report");
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Reports"
        description="Monthly maintenance PDFs, generated server-side from real monitoring data."
        actions={<Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setGenerateOpen(true)}>Generate report</Button>}
      />

      <Card className="overflow-hidden">
        {reports.loading && !reports.data ? (
          <div className="space-y-3 p-5">{Array.from({ length: 4 }).map((_, index) => <Skeleton key={index} className="h-12" />)}</div>
        ) : reports.error ? (
          <div className="p-5"><ErrorState message={reports.error} onRetry={reports.refetch} /></div>
        ) : reports.data?.reports.length === 0 ? (
          <EmptyState
            icon={<FileText className="h-5 w-5" />}
            title="No reports yet"
            description="Generate a monthly maintenance report to show clients the value of your work."
            action={<Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setGenerateOpen(true)}>Generate your first report</Button>}
          />
        ) : (
          <div className="divide-y divide-ink-100 dark:divide-ink-800/80">
            {reports.data?.reports.map((report) => (
              <div key={report.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-ink-200 bg-white text-ink-400 dark:border-ink-700 dark:bg-ink-900">
                  <FileText className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-[13px] font-medium text-ink-800 dark:text-ink-100">{monthLabel(monthOf(report.periodStart))}</span>
                    {report.clientName && <Badge className="hidden sm:inline-flex">{report.clientName}</Badge>}
                  </div>
                  <div className="text-[11px] text-ink-400">
                    {report.status === "ready" ? `${formatBytes(report.fileSize)} · generated ${timeAgo(report.generatedAt)}` : report.status === "failed" ? report.error ?? "Generation failed" : "Generating…"}
                    {report.status !== "ready" && report.status !== "failed" ? ` · requested ${timeAgo(report.createdAt)}` : ""}
                  </div>
                </div>
                <Badge tone={report.status === "ready" ? "success" : report.status === "failed" ? "danger" : "warning"}>{report.status}</Badge>
                <div className="flex items-center gap-1.5">
                  {report.status === "ready" && (
                    <a
                      href={`/api/reports/${report.id}/download`}
                      className="focus-ring inline-flex h-8 items-center gap-1.5 rounded-lg border border-ink-200 px-2.5 text-xs font-medium text-ink-600 hover:bg-ink-50 dark:border-ink-700 dark:text-ink-300 dark:hover:bg-ink-800"
                    >
                      <Download className="h-3.5 w-3.5" /> PDF
                    </a>
                  )}
                  <Button variant="ghost" size="sm" className="h-8 px-2 text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => setDeleting(report)}>
                    Delete
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Modal
        open={generateOpen}
        onClose={() => setGenerateOpen(false)}
        title="Generate maintenance report"
        description="A real PDF built from the monitoring data in the selected month."
        footer={
          <>
            <Button variant="outline" onClick={() => setGenerateOpen(false)} disabled={generating}>Cancel</Button>
            <Button onClick={generate} loading={generating} icon={!generating ? <FileText className="h-4 w-4" /> : undefined}>Generate PDF</Button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label htmlFor="reports-month" className="label">Report month</label>
            <input
              id="reports-month"
              type="month"
              value={month}
              max={new Date().toISOString().slice(0, 7)}
              onChange={(event) => setMonth(event.target.value)}
              className="focus-ring h-9 w-full rounded-lg border border-ink-200 bg-white px-3 text-sm dark:border-ink-700 dark:bg-ink-900"
            />
          </div>
          {me.entitlements.clients && (
            <Select label="Client (optional)" value={clientId} onChange={(event) => setClientId(event.target.value)}>
              <option value="">All websites in this workspace</option>
              {clients.data?.clients.map((client) => (
                <option key={client.id} value={client.id}>{client.name}</option>
              ))}
            </Select>
          )}
          <p className="rounded-lg bg-ink-50 px-3 py-2 text-[11px] leading-5 text-ink-500 dark:bg-ink-800/50 dark:text-ink-400">
            The PDF includes uptime, incidents, total downtime, average response time, SSL and domain status for every website in scope. Reports are kept on the server and can be downloaded any time.
          </p>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={remove}
        loading={deleteBusy}
        title="Delete this report?"
        description={deleting ? `The ${monthLabel(monthOf(deleting.periodStart))} report PDF will be removed from the server.` : ""}
        confirmLabel="Delete report"
      />
    </div>
  );
}
