import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, LockKeyhole } from 'lucide-react';
import { Button, Card } from './ui';

export function UpgradeNotice({
  title,
  description,
  features,
  icon,
}: {
  title: string;
  description: string;
  features: string[];
  icon?: ReactNode;
}) {
  return (
    <Card className="overflow-hidden">
      <div className="relative px-6 py-12 sm:px-12">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(16,185,129,0.08),transparent_60%)]" />
        <div className="relative mx-auto max-w-lg text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-brand-200 bg-brand-50 text-brand-700 dark:border-brand-900 dark:bg-brand-950/40 dark:text-brand-400">
            {icon ?? <LockKeyhole className="h-5 w-5" />}
          </div>
          <h2 className="mt-5 text-lg font-semibold tracking-[-0.02em] text-ink-900 dark:text-white">{title}</h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-ink-400 dark:text-ink-500">{description}</p>
          <ul className="mx-auto mt-6 grid max-w-sm gap-2 text-left">
            {features.map((feature) => (
              <li key={feature} className="flex items-start gap-2 text-[13px] text-ink-600 dark:text-ink-300">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-600 dark:text-brand-400" />
                {feature}
              </li>
            ))}
          </ul>
          <Link to="/billing" className="mt-7 inline-block">
            <Button>Compare plans</Button>
          </Link>
        </div>
      </div>
    </Card>
  );
}
