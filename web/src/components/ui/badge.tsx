import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';
import type { WebsiteStatus } from '../../lib/types';

type Tone = 'neutral' | 'success' | 'danger' | 'warning' | 'info' | 'brand';

const tones: Record<Tone, string> = {
  neutral: 'bg-ink-100 text-ink-600 border-ink-200/70 dark:bg-ink-800 dark:text-ink-300 dark:border-ink-700',
  success: 'bg-brand-50 text-brand-700 border-brand-200/70 dark:bg-brand-950/60 dark:text-brand-300 dark:border-brand-900',
  danger: 'bg-red-50 text-red-700 border-red-200/70 dark:bg-red-950/50 dark:text-red-300 dark:border-red-900/70',
  warning: 'bg-amber-50 text-amber-700 border-amber-200/70 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-900/70',
  info: 'bg-sky-50 text-sky-700 border-sky-200/70 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-900/70',
  brand: 'bg-brand-700 text-white border-brand-700 dark:bg-brand-500 dark:text-brand-950 dark:border-brand-500',
};

export function Badge({ tone = 'neutral', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium leading-4',
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

const statusConfig: Record<WebsiteStatus, { label: string; dot: string; tone: Tone }> = {
  up: { label: 'Operational', dot: 'bg-brand-500', tone: 'success' },
  down: { label: 'Down', dot: 'bg-red-500', tone: 'danger' },
  unknown: { label: 'Pending', dot: 'bg-amber-500', tone: 'warning' },
  paused: { label: 'Paused', dot: 'bg-ink-400', tone: 'neutral' },
};

export function StatusDot({ status, className, ping = false }: { status: WebsiteStatus; className?: string; ping?: boolean }) {
  const config = statusConfig[status];
  return (
    <span className={cn('relative flex h-2 w-2 shrink-0', className)}>
      {ping && status === 'down' && <span className={cn('absolute inline-flex h-full w-full animate-ping rounded-full opacity-60', config.dot)} />}
      <span className={cn('relative inline-flex h-2 w-2 rounded-full', config.dot)} />
    </span>
  );
}

export function StatusBadge({ status, className }: { status: WebsiteStatus; className?: string }) {
  const config = statusConfig[status];
  return (
    <Badge tone={config.tone} className={className}>
      <StatusDot status={status} />
      {config.label}
    </Badge>
  );
}

export function statusLabel(status: WebsiteStatus): string {
  return statusConfig[status]?.label ?? status;
}

export function CertificateBadge({ valid, expiresAt }: { valid: boolean | null; expiresAt: string | null }) {
  if (valid === null) return <Badge>SSL not checked</Badge>;
  if (!valid) return <Badge tone="danger">SSL problem</Badge>;
  const days = expiresAt ? Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 86_400_000) : null;
  if (days !== null && days <= 14) return <Badge tone="warning">SSL {days}d left</Badge>;
  return <Badge tone="success">SSL valid</Badge>;
}
