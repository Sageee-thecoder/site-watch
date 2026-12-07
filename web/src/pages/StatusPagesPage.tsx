import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ExternalLink, Globe2, Lock, Pencil, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { useAuth } from "../lib/auth";
import { useApi } from "../lib/hooks";
import { apiClient } from "../lib/api";
import { useToast } from "../lib/toast";
import type { Entitlements, StatusPageRow, WebsiteListItem } from "../lib/types";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Input,
  Modal,
  PageHeader,
  Select,
  Skeleton,
  Textarea,
  Toggle,
} from "../components/ui";
import { UpgradeNotice } from "../components/UpgradeNotice";
import { cn } from "../lib/cn";

function slugify(value: string): string {
  return value.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
}

export function StatusPagesPage() {
  const { me } = useAuth();
  const { success, error: toastError } = useToast();
  const pages = useApi<{ statusPages: StatusPageRow[] }>(me?.entitlements.statusPages ? "/status-pages" : null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<StatusPageRow | null>(null);
  const [deleting, setDeleting] = useState<StatusPageRow | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  if (!me) return null;

  if (!me.entitlements.statusPages) {
    return (
      <div>
        <PageHeader title="Status pages" description="A branded, client-facing view of your websites' health." />
        <UpgradeNotice
          title="Status pages are a Professional feature"
          description="Give clients a live, branded page showing availability, current incidents and historical uptime - without exposing your dashboard."
          features={[
            "Public or password-protected pages",
            "Live availability and incident history",
            "24h / 7d / 30d uptime per website",
            "Custom accent colour and logo on Agency",
          ]}
          icon={<ShieldCheck className="h-5 w-5" />}
        />
      </div>
    );
  }

  const remove = async () => {
    if (!deleting) return;
    setDeleteBusy(true);
    try {
      await apiClient.delete(`/status-pages/${deleting.id}`);
      success("Status page deleted");
      setDeleting(null);
      pages.refetch();
    } catch (err) {
      toastError(err instanceof Error ? err.message : "Could not delete this status page");
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Status pages"
        description="Branded public pages your clients can check any time."
        actions={<Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => { setEditing(null); setEditorOpen(true); }}>New status page</Button>}
      />

      {pages.loading && !pages.data ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 3 }).map((_, index) => <Skeleton key={index} className="h-56 rounded-xl" />)}</div>
      ) : pages.error ? (
        <ErrorState message={pages.error} onRetry={pages.refetch} />
      ) : pages.data?.statusPages.length === 0 ? (
        <Card>
          <EmptyState
            icon={<ShieldCheck className="h-5 w-5" />}
            title="No status pages yet"
            description="Create a page, choose which websites to show, and share the link with your client."
            action={<Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => { setEditing(null); setEditorOpen(true); }}>Create a status page</Button>}
          />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {pages.data?.statusPages.map((page) => (
            <Card key={page.id} className="flex flex-col overflow-hidden">
              <div className={cn("relative flex h-24 items-center justify-center border-b border-ink-100 dark:border-ink-800", page.theme === "dark" ? "bg-ink-950" : "bg-ink-50")}>
                <div className="absolute inset-0 opacity-40" style={{ background: `radial-gradient(ellipse at center, ${page.accentColor}33, transparent 65%)` }} />
                <div className="relative rounded-md border px-3 py-1.5 text-[11px] font-medium" style={{ borderColor: `${page.accentColor}55`, background: `${page.accentColor}18`, color: page.theme === "dark" ? page.accentColor : page.accentColor }}>
                  {page.title}
                </div>
                <div className="absolute right-2 top-2">
                  <Badge tone={page.isPublic ? "success" : "warning"}>{page.isPublic ? "Public" : "Private"}</Badge>
                </div>
              </div>
              <div className="flex flex-1 flex-col p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate text-[13px] font-semibold text-ink-900 dark:text-ink-100">{page.title}</h3>
                    <p className="mt-0.5 truncate font-mono text-[11px] text-ink-400">/status/{page.slug}</p>
                  </div>
                  <span className="shrink-0 text-[11px] text-ink-400">{page.websiteCount ?? 0} site{(page.websiteCount ?? 0) === 1 ? "" : "s"}</span>
                </div>
                {page.description && <p className="mt-2 line-clamp-2 text-[11px] leading-5 text-ink-400 dark:text-ink-500">{page.description}</p>}
                <div className="mt-4 flex items-center gap-2 border-t border-ink-100 pt-3 dark:border-ink-800">
                  <a href={`/status/${page.slug}`} target="_blank" rel="noreferrer" className="focus-ring inline-flex h-7 items-center gap-1 rounded-md border border-ink-200 px-2 text-[11px] font-medium text-ink-600 hover:bg-ink-50 dark:border-ink-700 dark:text-ink-300 dark:hover:bg-ink-800">
                    <ExternalLink className="h-3 w-3" /> Open
                  </a>
                  <Button variant="ghost" size="sm" className="h-7 px-2 text-[11px]" icon={<Pencil className="h-3 w-3" />} onClick={() => { setEditing(page); setEditorOpen(true); }}>
                    Edit
                  </Button>
                  <Button variant="ghost" size="sm" className="ml-auto h-7 px-2 text-[11px] text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40" icon={<Trash2 className="h-3 w-3" />} onClick={() => setDeleting(page)}>
                    Delete
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <StatusPageFormModal
        open={editorOpen}
        page={editing}
        entitlements={me.entitlements}
        onClose={() => setEditorOpen(false)}
        onSaved={() => pages.refetch()}
      />
      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={remove}
        loading={deleteBusy}
        title="Delete this status page?"
        description={`${deleting?.title ?? "This page"} and its public link will stop working.`}
        confirmLabel="Delete page"
      />
    </div>
  );
}

interface PageDetail extends StatusPageRow {
  websites: Array<{ id: string; name: string; url: string }>;
}

function StatusPageFormModal({
  open,
  page,
  entitlements,
  onClose,
  onSaved,
}: {
  open: boolean;
  page: StatusPageRow | null;
  entitlements: Entitlements;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { success } = useToast();
  const detail = useApi<{ statusPage: PageDetail }>(open && page ? `/status-pages/${page.id}` : null);
  const websites = useApi<{ websites: WebsiteListItem[] }>(open ? "/websites?pageSize=100" : null);
  const [form, setForm] = useState({
    title: "",
    slug: "",
    description: "",
    isPublic: true,
    password: "",
    accentColor: "#10b981",
    logoUrl: "",
    theme: "dark" as "dark" | "light",
  });
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [slugTouched, setSlugTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSlugTouched(Boolean(page));
    if (!page) {
      setForm({ title: "", slug: "", description: "", isPublic: true, password: "", accentColor: "#10b981", logoUrl: "", theme: "dark" });
      setSelectedIds([]);
    } else {
      setForm({
        title: page.title,
        slug: page.slug,
        description: page.description ?? "",
        isPublic: page.isPublic,
        password: "",
        accentColor: page.accentColor,
        logoUrl: page.logoUrl ?? "",
        theme: page.theme,
      });
      setSelectedIds([]);
    }
  }, [open, page]);

  useEffect(() => {
    if (!detail.data) return;
    const data = detail.data.statusPage;
    setForm({
      title: data.title,
      slug: data.slug,
      description: data.description ?? "",
      isPublic: data.isPublic,
      password: "",
      accentColor: data.accentColor,
      logoUrl: data.logoUrl ?? "",
      theme: data.theme,
    });
    setSelectedIds(data.websites.map((website) => website.id));
  }, [detail.data]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!form.isPublic && !form.password && !page?.hasPassword) {
      setError("Private pages need a password");
      return;
    }
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        title: form.title,
        slug: form.slug,
        description: form.description || null,
        isPublic: form.isPublic,
        theme: form.theme,
      };
      if (form.password) payload.password = form.password;
      if (entitlements.customBranding) {
        payload.accentColor = form.accentColor;
        payload.logoUrl = form.logoUrl || null;
      }
      if (!page) {
        payload.websiteIds = selectedIds;
        await apiClient.post("/status-pages", payload);
      } else {
        await apiClient.patch(`/status-pages/${page.id}`, payload);
        await apiClient.put(`/status-pages/${page.id}/websites`, { websiteIds: selectedIds });
      }
      success(page ? "Status page updated" : "Status page created");
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save this status page");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={page ? "Edit status page" : "New status page"}
      description="Pick the websites to display and how the page should look."
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" form="status-page-form" loading={saving}>{page ? "Save changes" : "Create page"}</Button>
        </>
      }
    >
      <form id="status-page-form" onSubmit={submit} className="space-y-4">
        {error && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-[13px] text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">{error}</div>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Page title"
            required
            value={form.title}
            onChange={(event) => {
              const title = event.target.value;
              setForm((current) => ({ ...current, title, ...(slugTouched ? {} : { slug: slugify(title) }) }));
            }}
            placeholder="Acme Status"
          />
          <Input
            label="URL slug"
            required
            value={form.slug}
            onChange={(event) => { setSlugTouched(true); setForm({ ...form, slug: slugify(event.target.value) }); }}
            hint={`Public link: /status/${form.slug || "your-slug"}`}
          />
        </div>
        <Textarea label="Description" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder="Live status of Acme's services." />
        <div className="rounded-lg border border-ink-200 p-3 dark:border-ink-800">
          <Toggle
            checked={form.isPublic}
            onChange={(isPublic) => setForm({ ...form, isPublic })}
            label="Public page"
            description="Turn off to require a password before viewing."
          />
          {!form.isPublic && (
            <div className="mt-3 border-t border-ink-100 pt-3 dark:border-ink-800">
              <Input
                label={page?.hasPassword ? "New password (optional)" : "Password"}
                type="password"
                value={form.password}
                onChange={(event) => setForm({ ...form, password: event.target.value })}
                placeholder={page?.hasPassword ? "Leave blank to keep the current password" : "At least 8 characters"}
              />
            </div>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="Theme" value={form.theme} onChange={(event) => setForm({ ...form, theme: event.target.value as "dark" | "light" })}>
            <option value="dark">Dark</option>
            <option value="light">Light</option>
          </Select>
          <div>
            <label className="label" htmlFor="accent-color">Accent colour</label>
            <div className="flex items-center gap-2">
              <input
                id="accent-color"
                type="color"
                disabled={!entitlements.customBranding}
                value={form.accentColor}
                onChange={(event) => setForm({ ...form, accentColor: event.target.value })}
                className="h-9 w-12 cursor-pointer rounded-lg border border-ink-200 bg-white p-1 disabled:cursor-not-allowed disabled:opacity-50 dark:border-ink-700 dark:bg-ink-900"
              />
              <span className="font-mono text-xs text-ink-500 dark:text-ink-400">{form.accentColor}</span>
              {!entitlements.customBranding && <span className="text-[10px] text-ink-400">Agency plan</span>}
            </div>
          </div>
        </div>

        <Input
          label="Logo URL"
          value={form.logoUrl}
          disabled={!entitlements.customBranding}
          onChange={(event) => setForm({ ...form, logoUrl: event.target.value })}
          placeholder="https://your-domain.com/logo.png"
          hint={entitlements.customBranding ? "Shown in the page header." : "Custom logo is available on the Agency plan."}
        />

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="label mb-0">Websites on this page</span>
            <span className="text-[11px] text-ink-400">{selectedIds.length} selected</span>
          </div>
          <div className="max-h-44 divide-y divide-ink-100 overflow-y-auto rounded-lg border border-ink-200 dark:divide-ink-800 dark:border-ink-800">
            {websites.loading ? (
              <div className="p-3"><Skeleton className="h-6" /></div>
            ) : websites.data?.websites.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-ink-400">
                No websites yet. <Link to="/websites" className="link">Add one first</Link>.
              </div>
            ) : (
              websites.data?.websites.map((website) => (
                <label key={website.id} className="flex cursor-pointer items-center gap-2.5 px-3 py-2 text-xs text-ink-600 hover:bg-ink-50 dark:text-ink-300 dark:hover:bg-ink-800/40">
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(website.id)}
                    onChange={(event) =>
                      setSelectedIds((current) => event.target.checked ? [...current, website.id] : current.filter((id) => id !== website.id))
                    }
                    className="h-3.5 w-3.5 rounded border-ink-300 text-brand-600 focus:ring-brand-500"
                  />
                  <Globe2 className="h-3.5 w-3.5 text-ink-400" />
                  <span className="flex-1 truncate">{website.name}</span>
                  <span className="truncate text-[10px] text-ink-400">{website.url.replace(/^https?:\/\//, "")}</span>
                </label>
              ))
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 rounded-lg bg-ink-50 px-3 py-2 text-[11px] text-ink-500 dark:bg-ink-800/50 dark:text-ink-400">
          {form.isPublic ? <Globe2 className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
          {form.isPublic ? "Anyone with the link can view this page." : "Visitors must enter the password you set."}
        </div>
      </form>
    </Modal>
  );
}
