import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Bell, Check, CheckCheck, FileText, Globe2, LockKeyhole, Plus, ShieldCheck, TriangleAlert, X } from "lucide-react";
import { useApi } from "../lib/hooks";
import { useAuth } from "../lib/auth";
import { apiClient } from "../lib/api";
import { useToast } from "../lib/toast";
import type { NotificationPreferences, NotificationRow } from "../lib/types";
import { Badge, Button, Card, CardBody, CardHeader, EmptyState, ErrorState, Input, PageHeader, Skeleton, Toggle } from "../components/ui";
import { timeAgo } from "../lib/format";
import { cn } from "../lib/cn";

function meta(type: string) {
  switch (type) {
    case "INCIDENT_DOWN":
      return { icon: TriangleAlert, className: "bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-400", label: "Downtime" };
    case "INCIDENT_RECOVERED":
      return { icon: ShieldCheck, className: "bg-brand-50 text-brand-700 dark:bg-brand-950/40 dark:text-brand-400", label: "Recovered" };
    case "SSL_INVALID":
    case "SSL_EXPIRING":
      return { icon: LockKeyhole, className: "bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400", label: "SSL" };
    case "DOMAIN_EXPIRING":
      return { icon: Globe2, className: "bg-sky-50 text-sky-600 dark:bg-sky-950/40 dark:text-sky-400", label: "Domain" };
    case "REPORT_READY":
      return { icon: FileText, className: "bg-violet-50 text-violet-600 dark:bg-violet-950/40 dark:text-violet-400", label: "Report" };
    default:
      return { icon: Bell, className: "bg-ink-100 text-ink-500 dark:bg-ink-800 dark:text-ink-300", label: "System" };
  }
}

export function NotificationsPage() {
  const { me } = useAuth();
  const { success, error: toastError } = useToast();
  const feed = useApi<{ notifications: NotificationRow[]; unreadCount: number }>("/notifications?limit=100");
  const preferences = useApi<{ preferences: NotificationPreferences }>("/notifications/preferences");
  const recipients = useApi<{ available: boolean; recipients: Array<{ id: string; email: string; name: string | null }> }>("/notifications/recipients");
  const [local, setLocal] = useState<NotificationPreferences | null>(null);
  const [saving, setSaving] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [recipientEmail, setRecipientEmail] = useState("");
  const [addingRecipient, setAddingRecipient] = useState(false);
  const [removingRecipient, setRemovingRecipient] = useState<string | null>(null);

  useEffect(() => {
    if (preferences.data) setLocal(preferences.data.preferences);
  }, [preferences.data]);

  const markRead = async (notification: NotificationRow) => {
    if (notification.readAt) return;
    try {
      await apiClient.post(`/notifications/${notification.id}/read`);
      feed.refetch();
    } catch {
      // Non-critical; the unread badge will refresh on the next load.
    }
  };

  const markAll = async () => {
    try {
      await apiClient.post("/notifications/read-all");
      success("All notifications marked as read");
      feed.refetch();
    } catch (err) {
      toastError(err instanceof Error ? err.message : "Could not mark notifications as read");
    }
  };

  const savePreferences = async () => {
    if (!local) return;
    setSaving(true);
    try {
      await apiClient.patch("/notifications/preferences", local);
      success("Notification preferences saved");
      preferences.refetch();
    } catch (err) {
      toastError(err instanceof Error ? err.message : "Could not save preferences");
    } finally {
      setSaving(false);
    }
  };

  const dirty = Boolean(local && preferences.data && JSON.stringify(local) !== JSON.stringify(preferences.data.preferences));

  const addRecipient = async (event: FormEvent) => {
    event.preventDefault();
    setAddingRecipient(true);
    try {
      await apiClient.post("/notifications/recipients", { email: recipientEmail });
      success("Alert recipient added");
      setRecipientEmail("");
      recipients.refetch();
    } catch (err) {
      toastError(err instanceof Error ? err.message : "Could not add this recipient");
    } finally {
      setAddingRecipient(false);
    }
  };

  const removeRecipient = async (id: string) => {
    setRemovingRecipient(id);
    try {
      await apiClient.delete(`/notifications/recipients/${id}`);
      success("Alert recipient removed");
      recipients.refetch();
    } catch (err) {
      toastError(err instanceof Error ? err.message : "Could not remove this recipient");
    } finally {
      setRemovingRecipient(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="Notifications"
        description="Downtime, recovery, SSL, domain and report alerts - in one inbox."
        actions={
          <Button variant="outline" size="sm" icon={<CheckCheck className="h-3.5 w-3.5" />} onClick={markAll} disabled={!feed.data?.unreadCount}>
            Mark all read
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card className="overflow-hidden xl:col-span-2">
          <CardHeader
            title="Inbox"
            description={feed.data ? `${feed.data.unreadCount} unread · ${feed.data.notifications.length} recent` : "Recent alerts"}
          />
          {feed.loading && !feed.data ? (
            <div className="space-y-3 p-5">{Array.from({ length: 4 }).map((_, index) => <Skeleton key={index} className="h-14" />)}</div>
          ) : feed.error ? (
            <div className="p-5"><ErrorState message={feed.error} onRetry={feed.refetch} /></div>
          ) : feed.data?.notifications.length === 0 ? (
            <EmptyState icon={<Bell className="h-5 w-5" />} title="No notifications" description="Alerts about your websites and reports will show up here." />
          ) : (
            <div className="divide-y divide-ink-100 dark:divide-ink-800/80">
              {feed.data?.notifications.map((notification) => {
                const info = meta(notification.type);
                const isOpen = expanded === notification.id;
                return (
                  <button
                    key={notification.id}
                    onClick={() => {
                      setExpanded(isOpen ? null : notification.id);
                      void markRead(notification);
                    }}
                    className={cn("flex w-full items-start gap-3 px-5 py-3.5 text-left transition-colors hover:bg-ink-50/70 dark:hover:bg-ink-800/30", !notification.readAt && "bg-brand-50/30 dark:bg-brand-950/10")}
                  >
                    <span className={cn("mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg", info.className)}>
                      <info.icon className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className={cn("truncate text-[13px]", notification.readAt ? "font-medium text-ink-700 dark:text-ink-200" : "font-semibold text-ink-900 dark:text-white")}>{notification.subject}</span>
                        {!notification.readAt && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-brand-500" />}
                      </div>
                      <div className={cn("mt-0.5 whitespace-pre-wrap text-[11px] leading-5 text-ink-400 dark:text-ink-500", !isOpen && "line-clamp-2")}>{notification.body}</div>
                      <div className="mt-1 flex items-center gap-2 text-[10px] text-ink-400">
                        <span>{timeAgo(notification.createdAt)}</span>
                        <span>·</span>
                        <span>{info.label}</span>
                        {notification.websiteName && (<><span>·</span><span>{notification.websiteName}</span></>)}
                        {notification.status === "failed" && <Badge tone="danger">Email failed</Badge>}
                      </div>
                    </div>
                    {notification.readAt && <Check className="mt-1 h-3 w-3 shrink-0 text-ink-300 dark:text-ink-600" />}
                  </button>
                );
              })}
            </div>
          )}
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Email preferences" description="Choose what SiteWatch sends you." />
            <CardBody className="space-y-4 pt-5">
              {!local ? (
                <Skeleton className="h-40" />
              ) : (
                <>
                  <Toggle
                    checked={local.emailEnabled}
                    onChange={(emailEnabled) => setLocal({ ...local, emailEnabled })}
                    label="Email notifications"
                    description="Master switch for all alert emails."
                  />
                  <div className="space-y-3.5 border-t border-ink-100 pt-4 dark:border-ink-800">
                    <Toggle checked={local.downtime} onChange={(downtime) => setLocal({ ...local, downtime })} label="Website down" description="When an incident opens." disabled={!local.emailEnabled} />
                    <Toggle checked={local.recovery} onChange={(recovery) => setLocal({ ...local, recovery })} label="Recovery" description="When a website comes back online." disabled={!local.emailEnabled} />
                    <Toggle checked={local.ssl} onChange={(ssl) => setLocal({ ...local, ssl })} label="SSL certificates" description="Invalid or expiring certificates." disabled={!local.emailEnabled} />
                    <Toggle checked={local.domain} onChange={(domain) => setLocal({ ...local, domain })} label="Domain expiry" description="Before a domain lapses." disabled={!local.emailEnabled} />
                    <Toggle checked={local.reports} onChange={(reports) => setLocal({ ...local, reports })} label="Report updates" description="When a report is ready." disabled={!local.emailEnabled} />
                  </div>
                  <Button size="sm" className="w-full" onClick={savePreferences} loading={saving} disabled={!dirty}>
                    Save preferences
                  </Button>
                </>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Extra alert recipients" description="Send alerts to a shared inbox or your client." />
            <CardBody className="space-y-3 pt-5">
              {!me?.entitlements.advancedNotifications ? (
                <div className="rounded-lg border border-dashed border-ink-200 px-3 py-3 text-[11px] leading-5 text-ink-400 dark:border-ink-800 dark:text-ink-500">
                  Extra alert recipients are an Agency feature.{" "}
                  <Link to="/billing" className="link">
                    View plans
                  </Link>
                </div>
              ) : (
                <>
                  <form onSubmit={addRecipient} className="flex items-start gap-2">
                    <div className="flex-1">
                      <Input
                        aria-label="Recipient email"
                        type="email"
                        required
                        value={recipientEmail}
                        onChange={(event) => setRecipientEmail(event.target.value)}
                        placeholder="ops@your-agency.com"
                        className="h-9"
                      />
                    </div>
                    <Button type="submit" size="sm" className="h-9" loading={addingRecipient} icon={!addingRecipient ? <Plus className="h-3.5 w-3.5" /> : undefined}>
                      Add
                    </Button>
                  </form>
                  <div className="space-y-1.5">
                    {recipients.data?.recipients.length ? (
                      recipients.data.recipients.map((recipient) => (
                        <div key={recipient.id} className="flex items-center gap-2 rounded-md border border-ink-100 px-2.5 py-1.5 text-[11px] dark:border-ink-800">
                          <span className="min-w-0 flex-1 truncate text-ink-600 dark:text-ink-300">{recipient.email}</span>
                          <button
                            type="button"
                            onClick={() => removeRecipient(recipient.id)}
                            disabled={removingRecipient === recipient.id}
                            className="rounded p-0.5 text-ink-400 transition hover:bg-red-50 hover:text-red-600 disabled:opacity-50 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                            aria-label={`Remove ${recipient.email}`}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      ))
                    ) : (
                      <p className="text-[11px] text-ink-400 dark:text-ink-500">No extra recipients yet.</p>
                    )}
                  </div>
                  <p className="text-[10px] leading-4 text-ink-400 dark:text-ink-500">
                    Recipients receive the same downtime, recovery, SSL, domain and report emails as workspace users.
                  </p>
                </>
              )}
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
