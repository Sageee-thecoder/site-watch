import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { MailCheck } from 'lucide-react';
import { AuthLayout } from '../../components/layout/AuthLayout';
import { Button, Input } from '../../components/ui';
import { apiClient } from '../../lib/api';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await apiClient.post('/auth/forgot-password', { email });
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send reset email');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Reset your password"
      subtitle="Enter your email and we'll send you a secure reset link."
      footer={
        <span>
          Remembered it?{' '}
          <Link to="/login" className="link">
            Back to sign in
          </Link>
        </span>
      }
    >
      {sent ? (
        <div className="rounded-xl border border-ink-200 bg-white p-5 text-center dark:border-ink-800 dark:bg-ink-900">
          <MailCheck className="mx-auto h-8 w-8 text-brand-600 dark:text-brand-400" />
          <h2 className="mt-3 text-sm font-semibold text-ink-900 dark:text-ink-100">Check your inbox</h2>
          <p className="mt-1 text-xs leading-5 text-ink-400 dark:text-ink-500">
            If an account exists for {email}, a reset link is on its way. It expires in one hour.
          </p>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {error && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-[13px] text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">{error}</div>}
          <Input label="Email address" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@studio.com" />
          <Button type="submit" className="w-full" size="lg" loading={loading}>
            Send reset link
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
