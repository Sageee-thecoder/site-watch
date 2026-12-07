import { useState, type ReactNode } from 'react';
import { AlertCircle, Check, Copy, Loader2, RefreshCw } from 'lucide-react';
import { cn } from '../../lib/cn';
import { Button } from './button';

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn('h-4 w-4 animate-spin text-ink-400', className)} />;
}

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  eyebrow?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1 text-[11px] font-semibold uppercase tracking-[0.1em] text-brand-700 dark:text-brand-400">{eyebrow}</div>}
        <h1 className="text-[22px] font-semibold tracking-[-0.03em] text-ink-900 dark:text-white">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm leading-6 text-ink-400 dark:text-ink-500">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: Array<{ id: T; label: string; count?: number }>;
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="flex items-center gap-1 overflow-x-auto rounded-lg border border-ink-200 bg-white p-1 dark:border-ink-800 dark:bg-ink-900/60">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          onClick={() => onChange(tab.id)}
          className={cn(
            'focus-ring inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium transition-colors',
            value === tab.id
              ? 'bg-ink-100 text-ink-900 dark:bg-ink-800 dark:text-white'
              : 'text-ink-500 hover:text-ink-800 dark:text-ink-400 dark:hover:text-ink-100',
          )}
        >
          {tab.label}
          {tab.count !== undefined && (
            <span className={cn('rounded px-1 text-[10px] tabular-nums', value === tab.id ? 'bg-white text-ink-500 dark:bg-ink-700 dark:text-ink-300' : 'bg-ink-100 text-ink-400 dark:bg-ink-800')}>
              {tab.count}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

export function ProgressBar({ value, max, className }: { value: number; max: number; className?: string }) {
  const percent = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div className={cn('h-1.5 w-full overflow-hidden rounded-full bg-ink-100 dark:bg-ink-800', className)}>
      <div
        className={cn('h-full rounded-full transition-all', percent >= 100 ? 'bg-amber-500' : 'bg-brand-600 dark:bg-brand-500')}
        style={{ width: `${percent}%` }}
      />
    </div>
  );
}

export function CopyButton({ value, label = 'Copy' }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="outline"
      size="sm"
      icon={copied ? <Check className="h-3.5 w-3.5 text-brand-600" /> : <Copy className="h-3.5 w-3.5" />}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1800);
        } catch {
          // Clipboard is unavailable on insecure origins; the value is visible for manual copy.
        }
      }}
    >
      {copied ? 'Copied' : label}
    </Button>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-ink-200 px-6 py-12 text-center dark:border-ink-800">
      <AlertCircle className="h-6 w-6 text-red-500" />
      <p className="max-w-sm text-sm text-ink-500 dark:text-ink-400">{message}</p>
      {onRetry && (
        <Button variant="outline" size="sm" icon={<RefreshCw className="h-3.5 w-3.5" />} onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-md bg-ink-100 dark:bg-ink-800/80', className)} />;
}

export function LoadingPage() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <div className="flex items-center gap-2 text-sm text-ink-400">
        <Spinner /> Loading…
      </div>
    </div>
  );
}

export function SectionLabel({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('text-[11px] font-semibold uppercase tracking-[0.09em] text-ink-400 dark:text-ink-500', className)}>{children}</div>;
}
