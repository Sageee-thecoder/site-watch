import { Link } from 'react-router-dom';
import { Compass } from 'lucide-react';
import { Button } from '../components/ui';
import { Logo } from '../components/Logo';

export function NotFoundPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-ink-50 px-6 text-center dark:bg-ink-950">
      <Logo className="mb-10" />
      <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-ink-200 bg-white text-ink-400 dark:border-ink-800 dark:bg-ink-900">
        <Compass className="h-5 w-5" />
      </div>
      <p className="mt-5 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-400">404</p>
      <h1 className="mt-2 text-2xl font-semibold tracking-[-0.03em] text-ink-900 dark:text-white">This page went missing</h1>
      <p className="mt-2 max-w-sm text-sm leading-6 text-ink-400 dark:text-ink-500">
        The page you were looking for doesn&apos;t exist or may have moved.
      </p>
      <Link to="/" className="mt-6">
        <Button>Back to dashboard</Button>
      </Link>
    </div>
  );
}
