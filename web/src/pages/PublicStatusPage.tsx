import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Clock, Lock, RefreshCw, ShieldCheck } from "lucide-react";
import { api, ApiError } from "../lib/api";
import type { PublicStatusResponse, WebsiteStatus } from "../lib/types";
import { formatDate, timeAgo } from "../lib/format";
import { cn } from "../lib/cn";

const statusCopy: Record<WebsiteStatus, string> = {
  up: "Operational",
  down: "Major outage",
  unknown: "Checking",
  paused: "Maintenance",
};

function statusColor(status: WebsiteStatus, accent: string): string {
  if (status === "up") return accent;
  if (status === "down") return "#ef4444";
  if (status === "unknown") return "#f59e0b";
  return "#94a3b8";
}

function UptimeCell({ label, value, muted }: { label: string; value: number | null; muted: string }) {
  return (
    <div className="text-right">
      <div className="text-[10px] uppercase tracking-[0.08em]" style={{ color: muted }}>{label}</div>
      <div className="mt-0.5 text-xs font-medium tabular-nums">{value === null ? "–" : `${value}%`}</div>
    </div>
  );
}

export function PublicStatusPage() {
  const { slug } = useParams<{ slug: string }>();
  const storageKey = `sitewatch-status-${slug}`;
  const [data, setData] = useState<PublicStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [needsPassword, setNeedsPassword] = useState(false);
  const [passwordInput, setPasswordInput] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(
    async (password?: string) => {
      if (!slug) return;
      setLoading(true);
      setError(null);
      try {
        const result = await api<PublicStatusResponse>(`/public/status/${slug}`, {
          headers: password ? { "x-status-password": password } : {},
        });
        setData(result);
        setNeedsPassword(false);
        setPasswordError(null);
        if (password) sessionStorage.setItem(storageKey, password);
      } catch (err) {
        if (err instanceof ApiError && (err.code === "STATUS_PASSWORD_REQUIRED" || err.code === "STATUS_PASSWORD_INVALID")) {
          setNeedsPassword(true);
          setData(null);
          if (err.code === "STATUS_PASSWORD_INVALID") setPasswordError("That password is not correct.");
        } else {
          setError(err instanceof Error ? err.message : "Could not load this status page");
        }
      } finally {
        setLoading(false);
      }
    },
    [slug, storageKey],
  );

  useEffect(() => {
    const stored = sessionStorage.getItem(storageKey) ?? undefined;
    void load(stored);
  }, [load, storageKey]);

  useEffect(() => {
    if (data) document.title = `${data.page.title} · Status`;
  }, [data]);

  const submitPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setPasswordError(null);
    await load(passwordInput);
    setSubmitting(false);
  };

  if (loading && !data && !needsPassword) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-ink-950">
        <div className="flex items-center gap-2 text-sm text-ink-400">
          <RefreshCw className="h-4 w-4 animate-spin" /> Loading status…
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-ink-950 px-6 text-center">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-ink-300">
          <ShieldCheck className="h-5 w-5" />
        </div>
        <h1 className="mt-4 text-lg font-semibold text-white">Status page unavailable</h1>
        <p className="mt-1 max-w-sm text-sm text-ink-400">{error}</p>
        <Link to="/" className="mt-5 text-xs font-medium text-brand-400 hover:underline">Go to SiteWatch</Link>
      </div>
    );
  }

  if (needsPassword) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-ink-950 px-4">
        <form onSubmit={submitPassword} className="w-full max-w-sm rounded-2xl border border-white/10 bg-white/[0.03] p-7 text-center shadow-lift">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full border border-brand-500/30 bg-brand-500/10 text-brand-400">
            <Lock className="h-5 w-5" />
          </div>
          <h1 className="mt-4 text-lg font-semibold text-white">This status page is private</h1>
          <p className="mt-1 text-xs leading-5 text-ink-400">Enter the password shared by the site owner to view it.</p>
          <input
            type="password"
            autoFocus
            value={passwordInput}
            onChange={(event) => setPasswordInput(event.target.value)}
            placeholder="Password"
            className="mt-5 h-10 w-full rounded-lg border border-white/10 bg-white/5 px-3 text-sm text-white placeholder:text-ink-500 focus:border-brand-500/60 focus:outline-none"
          />
          {passwordError && <p className="mt-2 text-left text-xs text-red-400">{passwordError}</p>}
          <button
            type="submit"
            disabled={submitting || !passwordInput}
            className="mt-3 h-10 w-full rounded-lg bg-brand-500 text-sm font-semibold text-brand-950 transition hover:bg-brand-400 disabled:opacity-50"
          >
            {submitting ? "Checking…" : "View status"}
          </button>
        </form>
      </div>
    );
  }

  if (!data) return null;

  const isDark = data.page.theme === "dark";
  const accent = data.page.accentColor;
  const muted = isDark ? "#8fa39a" : "#66756e";
  const border = isDark ? "border-white/10" : "border-black/[0.08]";
  const panel = isDark ? "bg-white/[0.03]" : "bg-white";
  const degraded = data.overallStatus !== "operational";
  const refresh = () => void load(sessionStorage.getItem(storageKey) ?? undefined);

  return (
    <div
      className={cn("min-h-screen pb-16", isDark ? "bg-[#080c0a] text-[#e7eee9]" : "bg-[#f7f8f7] text-[#121714]")}
      style={{ ["--accent" as string]: accent }}
    >
      <div className="mx-auto w-full max-w-3xl px-5 sm:px-8">
        <header className="flex items-center justify-between py-7">
          <div className="flex items-center gap-2.5">
            {data.page.logoUrl ? (
              <img src={data.page.logoUrl} alt="" className="h-7 max-w-[160px] object-contain" />
            ) : (
              <>
                <span className="flex h-7 w-7 items-center justify-center rounded-lg text-[13px] font-bold" style={{ background: accent, color: isDark ? "#04140e" : "#ffffff" }}>
                  ●
                </span>
                <span className="text-sm font-semibold tracking-[-0.02em]">SiteWatch Status</span>
              </>
            )}
          </div>
          <button onClick={refresh} className={cn("inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] transition", isDark ? "text-white/50 hover:bg-white/5 hover:text-white/80" : "text-black/50 hover:bg-black/5 hover:text-black/80")}>
            <RefreshCw className="h-3 w-3" /> Refresh
          </button>
        </header>

        <main>
          <div className="pb-6">
            <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.035em] sm:text-[30px]">{data.page.title}</h1>
            {data.page.description && <p className="mt-1.5 max-w-xl text-sm leading-6" style={{ color: muted }}>{data.page.description}</p>}
          </div>

          <div
            className={cn("flex items-center gap-3 rounded-xl border px-4 py-3.5", border)}
            style={{ background: degraded ? "rgba(245,158,11,0.08)" : `${accent}10` }}
          >
            <span className="relative flex h-2.5 w-2.5">
              {degraded && <span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-50" style={{ background: degraded ? "#f59e0b" : accent }} />}
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full" style={{ background: degraded ? "#f59e0b" : accent }} />
            </span>
            <div className="flex-1">
              <div className="text-sm font-semibold">{degraded ? "Some systems are experiencing issues" : "All systems operational"}</div>
              <div className="text-[11px]" style={{ color: muted }}>Updated {timeAgo(data.updatedAt)}</div>
            </div>
            <Clock className="h-4 w-4 opacity-30" />
          </div>

          {data.activeIncidents.length > 0 && (
            <section className="mt-8">
              <h2 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.1em]" style={{ color: muted }}>Active incidents</h2>
              <div className="space-y-2">
                {data.activeIncidents.map((incident) => (
                  <div key={incident.id} className="rounded-xl border border-red-500/25 bg-red-500/[0.07] px-4 py-3">
                    <div className="flex items-center gap-2 text-sm font-medium">
                      <span className="h-2 w-2 rounded-full bg-red-500" />
                      {incident.websiteName}
                      <span className="ml-auto rounded bg-red-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-red-500">Ongoing</span>
                    </div>
                    <div className="mt-1 pl-4 text-[11px]" style={{ color: muted }}>Started {timeAgo(incident.startedAt)} · we are investigating</div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="mt-8">
            <h2 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.1em]" style={{ color: muted }}>Services</h2>
            <div className={cn("overflow-hidden rounded-xl border", border, panel)}>
              {data.websites.length === 0 ? (
                <div className="px-4 py-10 text-center text-sm" style={{ color: muted }}>No services are listed on this page yet.</div>
              ) : (
                data.websites.map((website, index) => (
                  <div key={website.id} className={cn("flex flex-wrap items-center gap-3 px-4 py-3.5 sm:flex-nowrap", index > 0 && (isDark ? "border-t border-white/[0.06]" : "border-t border-black/[0.06]"))}>
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: statusColor(website.status, accent) }} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium">{website.name}</div>
                      <div className="text-[10px]" style={{ color: muted }}>{statusCopy[website.status]}</div>
                    </div>
                    <div className="flex items-center gap-5">
                      <UptimeCell label="24h" value={website.uptime.h24} muted={muted} />
                      <UptimeCell label="7d" value={website.uptime.d7} muted={muted} />
                      <UptimeCell label="30d" value={website.uptime.d30} muted={muted} />
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="mt-8">
            <h2 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.1em]" style={{ color: muted }}>Past incidents</h2>
            <div className={cn("overflow-hidden rounded-xl border", border, panel)}>
              {data.pastIncidents.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs" style={{ color: muted }}>No incidents in the last 14 days.</div>
              ) : (
                data.pastIncidents.map((incident, index) => (
                  <div key={incident.id} className={cn("flex flex-wrap items-center gap-2 px-4 py-3 text-xs", index > 0 && (isDark ? "border-t border-white/[0.06]" : "border-t border-black/[0.06]"))}>
                    <span className="h-1.5 w-1.5 rounded-full" style={{ background: accent }} />
                    <span className="font-medium">{incident.websiteName}</span>
                    <span style={{ color: muted }}>
                      {formatDate(incident.startedAt)} · {incident.durationSeconds !== null ? `${Math.max(1, Math.round(incident.durationSeconds / 60))} min` : "resolved"}
                    </span>
                    <span className="ml-auto rounded px-1.5 py-0.5 text-[10px] font-medium" style={{ background: `${accent}18`, color: accent }}>Resolved</span>
                  </div>
                ))
              )}
            </div>
          </section>
        </main>

        <footer className={cn("mt-12 flex flex-wrap items-center justify-between gap-3 border-t pt-6 text-[11px]", border)} style={{ color: muted }}>
          <span>Last updated {timeAgo(data.updatedAt)}</span>
          <Link to="/" className="inline-flex items-center gap-1.5 hover:underline">
            <ArrowLeft className="h-3 w-3" /> Powered by SiteWatch
          </Link>
        </footer>
      </div>
    </div>
  );
}
