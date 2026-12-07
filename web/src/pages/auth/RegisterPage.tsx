import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { AuthLayout } from '../../components/layout/AuthLayout';
import { Button, Input } from '../../components/ui';
import { apiClient } from '../../lib/api';
import { useAuth } from '../../lib/auth';

export function RegisterPage() {
  const [form, setForm] = useState({ name: '', accountName: '', email: '', password: '' });
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const { refresh } = useAuth();
  const navigate = useNavigate();

  const update = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) =>
    setForm((current) => ({ ...current, [key]: event.target.value }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await apiClient.post('/auth/register', form);
      await refresh();
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create your account');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Start watching in minutes"
      subtitle="Create your workspace. No credit card required."
      footer={
        <span>
          Already have an account?{' '}
          <Link to="/login" className="link">
            Sign in
          </Link>
        </span>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-[13px] text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Input label="Your name" autoComplete="name" required value={form.name} onChange={update('name')} placeholder="Ada Lovelace" />
          <Input
            label="Studio name"
            required
            value={form.accountName}
            onChange={update('accountName')}
            placeholder="Ada Web Studio"
            hint="Shown to your clients."
          />
        </div>
        <Input label="Email address" type="email" autoComplete="email" required value={form.email} onChange={update('email')} placeholder="you@studio.com" />
        <Input
          label="Password"
          type="password"
          autoComplete="new-password"
          required
          value={form.password}
          onChange={update('password')}
          placeholder="At least 10 characters"
          hint="Use at least 10 characters with a letter and a number."
        />
        <Button type="submit" className="w-full" size="lg" loading={loading} icon={!loading ? <ArrowRight className="h-4 w-4" /> : undefined}>
          Create my workspace
        </Button>
        <p className="text-center text-[11px] leading-5 text-ink-400 dark:text-ink-500">
          By creating an account you agree to monitor only websites you are authorised to check.
        </p>
      </form>
    </AuthLayout>
  );
}
