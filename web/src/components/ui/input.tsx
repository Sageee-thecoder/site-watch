import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { cn } from '../../lib/cn';

interface FieldExtras {
  label?: string;
  hint?: string;
  error?: string;
  leading?: ReactNode;
}

function FieldShell({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label?: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div>
      {label && (
        <label htmlFor={id} className="label">
          {label}
        </label>
      )}
      {children}
      {error ? (
        <p className="mt-1.5 text-xs text-red-600 dark:text-red-400">{error}</p>
      ) : hint ? (
        <p className="mt-1.5 text-xs text-ink-400 dark:text-ink-500">{hint}</p>
      ) : null}
    </div>
  );
}

const controlClass =
  'focus-ring w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm text-ink-900 placeholder:text-ink-400 transition-colors hover:border-ink-300 disabled:cursor-not-allowed disabled:opacity-60 dark:border-ink-700 dark:bg-ink-900 dark:text-ink-100 dark:placeholder:text-ink-500 dark:hover:border-ink-600';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement>, FieldExtras {}

export function Input({ label, hint, error, leading, className, id, ...props }: InputProps) {
  const generated = useId();
  const inputId = id ?? generated;
  return (
    <FieldShell id={inputId} label={label} hint={hint} error={error}>
      <div className="relative">
        {leading && <div className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-ink-400">{leading}</div>}
        <input id={inputId} className={cn(controlClass, 'h-9', leading ? 'pl-9' : false, error && 'border-red-400 dark:border-red-500', className)} {...props} />
      </div>
    </FieldShell>
  );
}

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement>, Omit<FieldExtras, 'leading'> {}

export function Textarea({ label, hint, error, className, id, ...props }: TextareaProps) {
  const generated = useId();
  const inputId = id ?? generated;
  return (
    <FieldShell id={inputId} label={label} hint={hint} error={error}>
      <textarea id={inputId} className={cn(controlClass, 'min-h-24 resize-y', error && 'border-red-400 dark:border-red-500', className)} {...props} />
    </FieldShell>
  );
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement>, Omit<FieldExtras, 'leading'> {}

export function Select({ label, hint, error, className, id, children, ...props }: SelectProps) {
  const generated = useId();
  const inputId = id ?? generated;
  return (
    <FieldShell id={inputId} label={label} hint={hint} error={error}>
      <select id={inputId} className={cn(controlClass, 'h-9 appearance-none bg-[length:16px] pr-9', className)} {...props}>
        {children}
      </select>
    </FieldShell>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  description,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
}) {
  return (
    <label className={cn('flex cursor-pointer items-start justify-between gap-4', disabled && 'cursor-not-allowed opacity-60')}>
      <span>
        <span className="block text-sm font-medium text-ink-800 dark:text-ink-100">{label}</span>
        {description && <span className="mt-0.5 block text-xs leading-5 text-ink-400 dark:text-ink-500">{description}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          'focus-ring relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition-colors',
          checked ? 'bg-brand-600 dark:bg-brand-500' : 'bg-ink-200 dark:bg-ink-700',
        )}
      >
        <span
          className={cn(
            'absolute top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform',
            checked ? 'translate-x-[18px]' : 'translate-x-0.5',
          )}
        />
      </button>
    </label>
  );
}
