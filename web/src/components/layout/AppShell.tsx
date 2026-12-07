import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  ChevronDown,
  CreditCard,
  FileText,
  Globe2,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Settings,
  ShieldCheck,
  Sun,
  TriangleAlert,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { Logo } from '../Logo';
import { useAuth } from '../../lib/auth';
import { useTheme } from '../../lib/theme';
import { useApi } from '../../lib/hooks';
import { useToast } from '../../lib/toast';
import { apiClient } from '../../lib/api';
import { cn } from '../../lib/cn';
import { Badge, ProgressBar } from '../ui';

const navGroups = [
  {
    label: 'Monitor',
    items: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard },
      { to: '/websites', label: 'Websites', icon: Globe2 },
      { to: '/incidents', label: 'Incidents', icon: TriangleAlert },
    ],
  },
  {
    label: 'Client work',
    items: [
      { to: '/clients', label: 'Clients', icon: Users },
      { to: '/status-pages', label: 'Status pages', icon: ShieldCheck },
      { to: '/reports', label: 'Reports', icon: FileText },
    ],
  },
  {
    label: 'Workspace',
    items: [
      { to: '/notifications', label: 'Notifications', icon: Bell },
      { to: '/billing', label: 'Billing', icon: CreditCard },
      { to: '/settings', label: 'Settings', icon: Settings },
    ],
  },
];

const sectionLabels: Record<string, string> = {
  '': 'Dashboard',
  websites: 'Websites',
  clients: 'Clients',
  incidents: 'Incidents',
  'status-pages': 'Status pages',
  reports: 'Reports',
  notifications: 'Notifications',
  billing: 'Billing',
  settings: 'Settings',
};

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');
}

function Splash() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-ink-50 dark:bg-ink-950">
      <div className="flex flex-col items-center gap-4">
        <Logo />
        <div className="h-1 w-24 overflow-hidden rounded-full bg-ink-200 dark:bg-ink-800">
          <div className="h-full w-1/2 animate-pulse rounded-full bg-brand-500" />
        </div>
      </div>
    </div>
  );
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { me } = useAuth();
  if (!me) return null;
  return (
    <aside className="flex h-full w-[248px] flex-col border-r border-ink-200/80 bg-ink-50/70 px-3 py-4 dark:border-ink-800/80 dark:bg-ink-950">
      <div className="px-2 pb-5">
        <Link to="/" onClick={onNavigate} className="focus-ring inline-flex rounded-lg">
          <Logo />
        </Link>
      </div>
      <nav className="flex-1 space-y-6 overflow-y-auto px-1 pb-4">
        {navGroups.map((group) => (
          <div key={group.label}>
            <div className="mb-1.5 px-2 text-[10px] font-semibold uppercase tracking-[0.11em] text-ink-400 dark:text-ink-600">{group.label}</div>
            <div className="space-y-0.5">
              {group.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    cn(
                      'group flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors',
                      isActive
                        ? 'bg-white text-ink-900 shadow-sm ring-1 ring-ink-200/80 dark:bg-ink-800 dark:text-white dark:ring-ink-700/80'
                        : 'text-ink-500 hover:bg-white/60 hover:text-ink-800 dark:text-ink-400 dark:hover:bg-ink-900 dark:hover:text-ink-100',
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      <item.icon className={cn('h-[17px] w-[17px]', isActive ? 'text-brand-700 dark:text-brand-400' : 'text-ink-400 group-hover:text-ink-600 dark:text-ink-500')} strokeWidth={1.8} />
                      {item.label}
                    </>
                  )}
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>

      <div className="space-y-3 px-1">
        <div className="rounded-xl border border-ink-200/70 bg-white p-3 shadow-soft dark:border-ink-800 dark:bg-ink-900">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-ink-800 dark:text-ink-100">{me.plan.name} plan</span>
            <Zap className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
          </div>
          <div className="mt-2.5 flex items-center justify-between text-[11px] text-ink-400 dark:text-ink-500">
            <span>Monitored websites</span>
            <span className="tabular-nums">
              {me.usage.websites}/{me.usage.maxWebsites}
            </span>
          </div>
          <ProgressBar className="mt-1.5" value={me.usage.websites} max={me.usage.maxWebsites} />
          <Link
            to="/billing"
            onClick={onNavigate}
            className="mt-3 flex items-center justify-between rounded-md bg-ink-50 px-2 py-1.5 text-[11px] font-medium text-ink-600 transition hover:bg-ink-100 dark:bg-ink-800/60 dark:text-ink-300 dark:hover:bg-ink-800"
          >
            {me.entitlements.planId === 'free' ? 'Upgrade plan' : 'Manage plan'}
            <ChevronDown className="h-3 w-3 -rotate-90" />
          </Link>
        </div>
        <div className="flex items-center gap-2.5 rounded-lg px-2 py-1.5">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-100 text-[11px] font-semibold text-brand-800 dark:bg-brand-900/50 dark:text-brand-300">
            {initials(me.user.name)}
          </div>
          <div className="min-w-0">
            <div className="truncate text-xs font-medium text-ink-800 dark:text-ink-100">{me.user.name}</div>
            <div className="truncate text-[10px] text-ink-400">{me.account.name}</div>
          </div>
        </div>
      </div>
    </aside>
  );
}

export function AppShell() {
  const { me, loading, logout } = useAuth();
  const { resolved, toggle } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const { success, error } = useToast();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [resending, setResending] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const notifications = useApi<{ unreadCount: number }>(me ? '/notifications?limit=1' : null, [location.pathname]);

  useEffect(() => {
    setMobileOpen(false);
    setUserMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setUserMenuOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  if (loading) return <Splash />;
  if (!me) return <Navigate to="/login" replace state={{ from: location.pathname }} />;

  const segments = location.pathname.split('/').filter(Boolean);
  const section = sectionLabels[segments[0] ?? ''] ?? segments[0] ?? 'Dashboard';

  const resendVerification = async () => {
    setResending(true);
    try {
      await apiClient.post('/auth/resend-verification');
      success('Verification email sent. Check your inbox.');
    } catch (err) {
      error(err instanceof Error ? err.message : 'Could not send verification email');
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="flex min-h-screen bg-ink-50 dark:bg-ink-950">
      <div className="hidden lg:block">
        <div className="sticky top-0 h-screen">
          <Sidebar />
        </div>
      </div>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-ink-950/50 backdrop-blur-[2px]" onClick={() => setMobileOpen(false)} />
          <div className="relative h-full w-[270px] animate-fade-in shadow-lift">
            <Sidebar onNavigate={() => setMobileOpen(false)} />
            <button
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-4 rounded-md p-1 text-ink-400 hover:bg-ink-100 dark:hover:bg-ink-800"
              aria-label="Close menu"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-ink-200/80 bg-ink-50/85 backdrop-blur-md dark:border-ink-800/80 dark:bg-ink-950/85">
          <div className="flex h-14 items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setMobileOpen(true)}
                className="focus-ring rounded-md p-1.5 text-ink-500 hover:bg-ink-100 dark:hover:bg-ink-800 lg:hidden"
                aria-label="Open menu"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="flex items-center gap-1.5 text-[13px]">
                <span className="hidden text-ink-400 dark:text-ink-500 sm:inline">Workspace</span>
                <span className="hidden text-ink-300 dark:text-ink-700 sm:inline">/</span>
                <span className="font-medium text-ink-800 dark:text-ink-100">{section}</span>
              </div>
            </div>
            <div className="flex items-center gap-1 sm:gap-2">
              <button
                onClick={toggle}
                className="focus-ring rounded-md p-1.5 text-ink-500 transition hover:bg-ink-100 hover:text-ink-800 dark:text-ink-400 dark:hover:bg-ink-800 dark:hover:text-ink-100"
                aria-label={resolved === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              >
                {resolved === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
              <Link
                to="/notifications"
                className="focus-ring relative rounded-md p-1.5 text-ink-500 transition hover:bg-ink-100 hover:text-ink-800 dark:text-ink-400 dark:hover:bg-ink-800 dark:hover:text-ink-100"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
                {(notifications.data?.unreadCount ?? 0) > 0 && (
                  <span className="absolute right-1 top-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-brand-600 px-0.5 text-[8px] font-semibold text-white">
                    {notifications.data && notifications.data.unreadCount > 9 ? '9+' : notifications.data?.unreadCount}
                  </span>
                )}
              </Link>
              <div className="mx-1 h-5 w-px bg-ink-200 dark:bg-ink-800" />
              <div className="relative" ref={menuRef}>
                <button
                  onClick={() => setUserMenuOpen((open) => !open)}
                  className="focus-ring flex items-center gap-2 rounded-lg p-1 pr-1.5 transition hover:bg-ink-100 dark:hover:bg-ink-800"
                  aria-haspopup="menu"
                  aria-expanded={userMenuOpen}
                >
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-100 text-[11px] font-semibold text-brand-800 dark:bg-brand-900/50 dark:text-brand-300">
                    {initials(me.user.name)}
                  </span>
                  <span className="hidden max-w-[120px] truncate text-xs font-medium text-ink-700 dark:text-ink-200 sm:block">{me.user.name}</span>
                  <ChevronDown className="hidden h-3 w-3 text-ink-400 sm:block" />
                </button>
                {userMenuOpen && (
                  <div className="absolute right-0 top-full z-50 mt-2 w-60 animate-fade-in overflow-hidden rounded-xl border border-ink-200 bg-white shadow-lift dark:border-ink-800 dark:bg-ink-900" role="menu">
                    <div className="border-b border-ink-100 px-3 py-2.5 dark:border-ink-800">
                      <div className="truncate text-[13px] font-medium text-ink-900 dark:text-ink-100">{me.user.name}</div>
                      <div className="truncate text-[11px] text-ink-400">{me.user.email}</div>
                      <div className="mt-1.5 flex items-center gap-1.5">
                        <Badge tone="neutral">{me.account.name}</Badge>
                        <Badge tone={me.entitlements.planId === 'free' ? 'neutral' : 'success'}>{me.plan.name}</Badge>
                      </div>
                    </div>
                    <div className="p-1">
                      <Link to="/settings" className="flex items-center gap-2 rounded-md px-2.5 py-2 text-[13px] text-ink-600 hover:bg-ink-50 dark:text-ink-300 dark:hover:bg-ink-800">
                        <Settings className="h-3.5 w-3.5" /> Settings
                      </Link>
                      <Link to="/billing" className="flex items-center gap-2 rounded-md px-2.5 py-2 text-[13px] text-ink-600 hover:bg-ink-50 dark:text-ink-300 dark:hover:bg-ink-800">
                        <CreditCard className="h-3.5 w-3.5" /> Billing
                      </Link>
                      <button
                        onClick={async () => {
                          await logout();
                          navigate('/login');
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] text-ink-600 hover:bg-ink-50 dark:text-ink-300 dark:hover:bg-ink-800"
                      >
                        <LogOut className="h-3.5 w-3.5" /> Sign out
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
          {!me.user.emailVerified && (
            <div className="flex items-center justify-center gap-2 border-t border-amber-200/60 bg-amber-50 px-4 py-1.5 text-[11px] text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
              <span className="hidden sm:inline">Verify your email to secure your account.</span>
              <span className="sm:hidden">Email not verified.</span>
              <button onClick={resendVerification} disabled={resending} className="font-semibold underline underline-offset-2 disabled:opacity-50">
                {resending ? 'Sending…' : 'Resend verification'}
              </button>
            </div>
          )}
        </header>

        <main className="flex-1">
          <div className="mx-auto w-full max-w-[1220px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
