import { cn } from '../lib/cn';

export function LogoMark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-[9px] bg-brand-700 text-brand-50',
        className,
      )}
    >
      <svg viewBox="0 0 32 32" fill="none" className="h-full w-full p-[7px]" aria-hidden="true">
        <circle cx="16" cy="16" r="9" stroke="currentColor" strokeWidth="1.5" opacity="0.45" />
        <circle cx="16" cy="16" r="5" stroke="currentColor" strokeWidth="1.5" opacity="0.75" />
        <circle cx="16" cy="16" r="1.9" fill="currentColor" />
        <path d="M16 4v3M16 25v3M4 16h3M25 16h3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    </span>
  );
}

export function Logo({ className, markClassName }: { className?: string; markClassName?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <LogoMark className={cn('h-8 w-8', markClassName)} />
      <span className="text-[17px] font-semibold tracking-[-0.03em] text-ink-900 dark:text-white">
        Site<span className="text-brand-700 dark:text-brand-400">Watch</span>
      </span>
    </span>
  );
}
