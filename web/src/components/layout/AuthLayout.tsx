import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Activity, BellRing, FileText, ShieldCheck, Users } from 'lucide-react';
import { Logo } from '../Logo';

export function AuthLayout({
  children,
  title,
  subtitle,
  footer,
}: {
  children: ReactNode;
  title: string;
  subtitle: string;
  footer?: ReactNode;
}) {
  return (
    <div className="min-h-screen bg-ink-50 dark:bg-ink-950 lg:grid lg:grid-cols-[1fr_1.05fr]">
      <div className="flex min-h-screen flex-col px-6 py-8 sm:px-10 lg:px-14">
        <Link to="/" className="focus-ring inline-flex w-fit rounded-lg">
          <Logo />
        </Link>
        <div className="flex flex-1 items-center py-10">
          <div className="mx-auto w-full max-w-[400px]">
            <h1 className="text-[26px] font-semibold tracking-[-0.035em] text-ink-900 dark:text-white">{title}</h1>
            <p className="mt-2 text-sm leading-6 text-ink-400 dark:text-ink-400">{subtitle}</p>
            <div className="mt-8">{children}</div>
            {footer && <div className="mt-6 text-sm text-ink-400 dark:text-ink-500">{footer}</div>}
          </div>
        </div>
        <p className="text-xs text-ink-400 dark:text-ink-600">© {new Date().getFullYear()} SiteWatch · Website monitoring for web professionals</p>
      </div>

      <div className="relative hidden overflow-hidden bg-ink-950 lg:block">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(16,185,129,0.16),transparent_55%),radial-gradient(ellipse_at_bottom_left,rgba(16,185,129,0.08),transparent_45%)]" />
        <div
          className="absolute inset-0 opacity-[0.13]"
          style={{
            backgroundImage:
              'linear-gradient(rgba(255,255,255,0.12) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.12) 1px, transparent 1px)',
            backgroundSize: '44px 44px',
            maskImage: 'radial-gradient(ellipse at center, black 30%, transparent 75%)',
          }}
        />
        <div className="relative flex h-full flex-col justify-between p-14">
          <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.14em] text-brand-300/80">
            <span className="h-1.5 w-1.5 rounded-full bg-brand-400" />
            Uptime · SSL · Domains · Reports
          </div>

          <div className="max-w-md">
            <p className="text-[30px] font-semibold leading-[1.2] tracking-[-0.035em] text-white">
              Know when your clients&apos; websites have problems
              <span className="text-brand-400"> before your clients do.</span>
            </p>
            <p className="mt-4 text-sm leading-6 text-ink-300">
              One operations dashboard for every site you maintain. Real checks, real incidents, and client-ready reports.
            </p>

            <div className="mt-10 grid gap-3">
              {[
                { icon: Activity, title: 'Uptime & performance', body: 'HTTP checks with response-time history and incident detection.' },
                { icon: ShieldCheck, title: 'SSL & domain expiry', body: 'Warnings before a certificate or domain lapses.' },
                { icon: Users, title: 'Client-ready everything', body: 'Branded status pages and monthly maintenance reports.' },
              ].map((item) => (
                <div key={item.title} className="flex items-start gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-4">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-500/10 text-brand-400">
                    <item.icon className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="text-[13px] font-medium text-white">{item.title}</div>
                    <div className="mt-0.5 text-xs leading-5 text-ink-400">{item.body}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-6 text-xs text-ink-500">
            <span className="inline-flex items-center gap-1.5"><BellRing className="h-3.5 w-3.5" /> Downtime alerts</span>
            <span className="inline-flex items-center gap-1.5"><FileText className="h-3.5 w-3.5" /> PDF reports</span>
          </div>
        </div>
      </div>
    </div>
  );
}
