import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Bell, CheckCircle2, KeyRound, Laptop, Moon, Monitor, ShieldCheck, Sun, UserRound, XCircle } from "lucide-react";
import { useAuth } from "../lib/auth";
import { useTheme } from "../lib/theme";
import { useApi } from "../lib/hooks";
import { apiClient } from "../lib/api";
import { useToast } from "../lib/toast";
import type { AuditLogRow, SessionRow } from "../lib/types";
import { Badge, Button, Card, CardBody, CardHeader, Input, PageHeader, Skeleton } from "../components/ui";
import { formatDateTime, timeAgo } from "../lib/format";
import { cn } from "../lib/cn";

export function SettingsPage() {
  const { me, refresh } = useAuth();
  const { mode, setMode } = useTheme();
  const { success, error: toastError } = useToast();
  const sessions = useApi<{ sessions: SessionRow[] }>("/auth/sessions");
  const auditLogs = useApi<{ logs: AuditLogRow[] }>("/account/audit-logs");

  const [profile, setProfile] = useState({ name: "", accountName: "" });
  const [savingProfile, setSavingProfile] = useState(false);
  const [passwords, setPasswords] = useState({ currentPassword: "", newPassword: "", confirm: "" });
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const [revoking, setRevoking] = useState<string | null>(null);

  useEffect(() => {
    if (me) setProfile({ name: me.user.name, accountName: me.account.name });
  }, [me]);

  if (!me) return null;

  const saveProfile = async (event: FormEvent) => {
    event.preventDefault();
    setSavingProfile(true);
    try {
      await apiClient.patch("/account", profile);
      await refresh();
      success("Profile updated");
    } catch (err) {
      toastError(err instanceof Error ? err.message : "Could not update your profile");
    } finally {
      setSavingProfile(false);
    }
  };

  const savePassword = async (event: FormEvent) => {
    event.preventDefault();
    setPasswordError(null);
    if (passwords.newPassword !== passwords.confirm) {
      setPasswordError("New passwords do not match");
      return;
    }
    setSavingPassword(true);
    try {
      await apiClient.post("/account/password", { currentPassword: passwords.currentPassword, newPassword: passwords.newPassword });
      success("Password changed. Other sessions were signed out.");
      setPasswords({ currentPassword: "", newPassword: "", confirm: "" });
      sessions.refetch();
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : "Could not change your password");
    } finally {
      setSavingPassword(false);
    }
  };

  const revoke = async (sessionId: string) => {
    setRevoking(sessionId);
    try {
      await apiClient.delete(`/auth/sessions/${sessionId}`);
      success("Session revoked");
      sessions.refetch();
    } catch (err) {
      toastError(err instanceof Error ? err.message : "Could not revoke this session");
    } finally {
      setRevoking(null);
    }
  };

  const resend = async () => {
    setResending(true);
    try {
      await apiClient.post("/auth/resend-verification");
      success("Verification email sent");
    } catch (err) {
      toastError(err instanceof Error ? err.message : "Could not send the verification email");
    } finally {
      setResending(false);
    }
  };

  const themes = [
    { id: "light" as const, label: "Light", icon: Sun },
    { id: "dark" as const, label: "Dark", icon: Moon },
    { id: "system" as const, label: "System", icon: Monitor },
  ];

  return (
    <div>
      <PageHeader title="Settings" description="Your profile, security and workspace preferences." />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Card>
            <CardHeader title="Profile" description="How you and your workspace appear in SiteWatch." />
            <CardBody className="pt-5">
              <form onSubmit={saveProfile} className="space-y-4">
                <div className="flex items-center gap-3 rounded-lg border border-ink-200 px-3 py-2.5 text-xs dark:border-ink-800">
                  <UserRound className="h-4 w-4 text-ink-400" />
                  <div className="flex-1">
                    <div className="font-medium text-ink-700 dark:text-ink-200">{me.user.email}</div>
                    <div className="text-[10px] text-ink-400">Sign-in email cannot be changed here.</div>
                  </div>
                  {me.user.emailVerified ? (
                    <Badge tone="success"><CheckCircle2 className="h-3 w-3" /> Verified</Badge>
                  ) : (
                    <>
                      <Badge tone="warning"><XCircle className="h-3 w-3" /> Unverified</Badge>
                      <Button type="button" variant="outline" size="sm" onClick={resend} loading={resending}>Resend</Button>
                    </>
                  )}
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Input label="Your name" value={profile.name} onChange={(event) => setProfile({ ...profile, name: event.target.value })} required />
                  <Input label="Studio / workspace name" value={profile.accountName} onChange={(event) => setProfile({ ...profile, accountName: event.target.value })} required />
                </div>
                <div className="flex justify-end">
                  <Button type="submit" size="sm" loading={savingProfile}>Save profile</Button>
                </div>
              </form>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Password" description="Use at least 10 characters with a letter and a number." />
            <CardBody className="pt-5">
              <form onSubmit={savePassword} className="space-y-4">
                {passwordError && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-[13px] text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">{passwordError}</div>}
                <Input label="Current password" type="password" autoComplete="current-password" required value={passwords.currentPassword} onChange={(event) => setPasswords({ ...passwords, currentPassword: event.target.value })} />
                <div className="grid gap-4 sm:grid-cols-2">
                  <Input label="New password" type="password" autoComplete="new-password" required value={passwords.newPassword} onChange={(event) => setPasswords({ ...passwords, newPassword: event.target.value })} />
                  <Input label="Confirm new password" type="password" autoComplete="new-password" required value={passwords.confirm} onChange={(event) => setPasswords({ ...passwords, confirm: event.target.value })} />
                </div>
                <div className="flex justify-end">
                  <Button type="submit" size="sm" loading={savingPassword} icon={!savingPassword ? <KeyRound className="h-3.5 w-3.5" /> : undefined}>Change password</Button>
                </div>
              </form>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Recent account activity" description="Audit log of important actions in this workspace." />
            {auditLogs.loading && !auditLogs.data ? (
              <div className="space-y-3 p-5">{Array.from({ length: 3 }).map((_, index) => <Skeleton key={index} className="h-9" />)}</div>
            ) : (
              <div className="max-h-80 divide-y divide-ink-100 overflow-y-auto dark:divide-ink-800/80">
                {auditLogs.data?.logs.length ? auditLogs.data.logs.map((log) => (
                  <div key={log.id} className="flex items-center gap-3 px-5 py-2.5 text-xs">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-ink-300 dark:text-ink-600" />
                    <span className="min-w-0 flex-1 truncate font-medium text-ink-600 dark:text-ink-300">{log.action.replace(/[._]/g, " ")}</span>
                    <span className="hidden text-ink-400 sm:block">{log.userName ?? "System"}</span>
                    <span className="text-[10px] text-ink-400">{formatDateTime(log.createdAt)}</span>
                  </div>
                )) : <div className="px-5 py-8 text-center text-xs text-ink-400">No activity recorded yet.</div>}
              </div>
            )}
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Appearance" description="Applies to this browser." />
            <CardBody className="pt-4">
              <div className="grid grid-cols-3 gap-2">
                {themes.map((theme) => (
                  <button
                    key={theme.id}
                    onClick={() => setMode(theme.id)}
                    className={cn(
                      "focus-ring flex flex-col items-center gap-1.5 rounded-lg border px-2 py-3 text-[11px] font-medium transition",
                      mode === theme.id
                        ? "border-brand-500/50 bg-brand-50 text-brand-800 dark:bg-brand-950/40 dark:text-brand-300"
                        : "border-ink-200 text-ink-500 hover:bg-ink-50 dark:border-ink-800 dark:text-ink-400 dark:hover:bg-ink-800/50",
                    )}
                  >
                    <theme.icon className="h-4 w-4" />
                    {theme.label}
                  </button>
                ))}
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Active sessions" description="Devices signed into your account." />
            {sessions.loading && !sessions.data ? (
              <div className="space-y-3 p-5">{Array.from({ length: 2 }).map((_, index) => <Skeleton key={index} className="h-12" />)}</div>
            ) : (
              <div className="divide-y divide-ink-100 dark:divide-ink-800/80">
                {sessions.data?.sessions.map((session) => (
                  <div key={session.id} className="flex items-start gap-3 px-5 py-3">
                    <Laptop className="mt-0.5 h-4 w-4 shrink-0 text-ink-400" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-xs font-medium text-ink-700 dark:text-ink-200">
                        {session.current ? "This device" : "Other device"}
                        {session.current && <Badge tone="success">Current</Badge>}
                      </div>
                      <div className="truncate text-[10px] text-ink-400" title={session.userAgent ?? ""}>{session.userAgent ?? "Unknown browser"}</div>
                      <div className="text-[10px] text-ink-400">{session.ip ?? "Unknown IP"} · active {timeAgo(session.lastUsedAt)}</div>
                    </div>
                    {!session.current && (
                      <Button variant="ghost" size="sm" className="h-7 px-2 text-[11px] text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40" loading={revoking === session.id} onClick={() => revoke(session.id)}>
                        Revoke
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Link to="/notifications" className="block">
            <Card className="transition hover:border-brand-300 dark:hover:border-brand-800">
              <CardBody className="flex items-center gap-3 pt-5">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-ink-100 text-ink-500 dark:bg-ink-800 dark:text-ink-300"><Bell className="h-4 w-4" /></span>
                <div className="flex-1">
                  <div className="text-xs font-medium text-ink-800 dark:text-ink-100">Notification preferences</div>
                  <div className="text-[10px] text-ink-400">Email alerts for downtime, SSL and domains</div>
                </div>
                <span className="text-xs text-ink-300">→</span>
              </CardBody>
            </Card>
          </Link>
        </div>
      </div>
    </div>
  );
}
