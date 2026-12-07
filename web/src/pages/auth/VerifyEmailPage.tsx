import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, MailCheck, XCircle } from 'lucide-react';
import { AuthLayout } from '../../components/layout/AuthLayout';
import { Button, Input } from '../../components/ui';
import { apiClient } from '../../lib/api';
import { useAuth } from '../../lib/auth';

type State = 'idle' | 'loading' | 'success' | 'error';

export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [state, setState] = useState<State>('idle');
  const [error, setError] = useState<string | null>(null);
  const [manualToken, setManualToken] = useState(token);
  const [resending, setResending] = useState(false);
  const [resent, setResent] = useState(false);
  const started = useRef(false);
  const { refresh, me } = useAuth();

  const verify = async (value: string) => {
    if (!value) return;
    setState('loading');
    setError(null);
    try {
      await apiClient.post('/auth/verify-email', { token: value });
      setState('success');
      await refresh();
    } catch (err) {
      setState('error');
      setError(err instanceof Error ? err.message : 'Verification failed');
    }
  };

  useEffect(() => {
    if (token && !started.current) {
      started.current = true;
      void verify(token);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void verify(manualToken);
  };

  return (
    <AuthLayout
      title="Verify your email"
      subtitle="Confirm your email address to secure your workspace and receive alerts."
      footer={
        <span>
          Back to{' '}
          <Link to="/" className="link">
            your dashboard
          </Link>
        </span>
      }
    >
      {state === 'success' ? (
        <div className="rounded-xl border border-brand-200 bg-brand-50 p-5 text-center dark:border-brand-900 dark:bg-brand-950/40">
          <CheckCircle2 className="mx-auto h-8 w-8 text-brand-600 dark:text-brand-400" />
          <h2 className="mt-3 text-sm font-semibold text-brand-900 dark:text-brand-100">Email verified</h2>
          <p className="mt-1 text-xs leading-5 text-brand-700 dark:text-brand-300">Your account is confirmed. You can continue using SiteWatch.</p>
          <Link to="/">
            <Button className="mt-4" size="sm">
              Go to dashboard
            </Button>
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {state === 'loading' && (
            <div className="rounded-lg border border-ink-200 bg-white px-3 py-2.5 text-[13px] text-ink-500 dark:border-ink-800 dark:bg-ink-900 dark:text-ink-400">
              Verifying your email…
            </div>
          )}
          {state === 'error' && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-[13px] text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
              {error}
            </div>
          )}
          {state !== 'loading' && (
            <form onSubmit={submit} className="space-y-3">
              <Input
                label="Verification token"
                value={manualToken}
                onChange={(event) => setManualToken(event.target.value)}
                placeholder="Paste the token from your email"
                hint="The link in your email fills this automatically."
              />
              <Button type="submit" className="w-full" disabled={!manualToken}>
                Verify email
              </Button>
            </form>
          )}
          {me && !me.user.emailVerified && (
            <div className="flex items-start gap-2.5 rounded-lg border border-ink-200 bg-white p-3 text-xs text-ink-500 dark:border-ink-800 dark:bg-ink-900 dark:text-ink-400">
              <MailCheck className="mt-0.5 h-4 w-4 shrink-0 text-ink-400" />
              <div className="flex-1">
                Didn&apos;t get the email?
                <button
                  className="ml-1 font-medium text-brand-700 hover:underline dark:text-brand-400"
                  disabled={resending || resent}
                  onClick={async () => {
                    setResending(true);
                    try {
                      await apiClient.post('/auth/resend-verification');
                      setResent(true);
                    } finally {
                      setResending(false);
                    }
                  }}
                >
                  {resending ? 'Sending…' : resent ? 'Sent' : 'Resend it'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </AuthLayout>
  );
}
