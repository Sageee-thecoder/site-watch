import { useEffect, useState, type FormEvent } from 'react';
import { Globe2, Plus } from 'lucide-react';
import { Button, Input, Modal, Select, Toggle } from './ui';
import { apiClient } from '../lib/api';
import { useApi } from '../lib/hooks';
import { useToast } from '../lib/toast';
import { useAuth } from '../lib/auth';
import type { ClientRow, Entitlements, WebsiteListItem } from '../lib/types';
import { Link } from 'react-router-dom';

const INTERVALS = [1, 5, 10, 15, 30, 60, 120, 360, 720, 1440];

function intervalLabel(minutes: number): string {
  if (minutes < 60) return `Every ${minutes} minute${minutes === 1 ? '' : 's'}`;
  if (minutes === 60) return 'Every hour';
  if (minutes < 1440) return `Every ${minutes / 60} hours`;
  return 'Once a day';
}

export function WebsiteFormModal({
  open,
  onClose,
  onCreated,
  entitlements,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (website: WebsiteListItem) => void;
  entitlements: Entitlements;
}) {
  const { success, error: toastError } = useToast();
  const { refresh } = useAuth();
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [interval, setIntervalValue] = useState(entitlements.minIntervalMinutes);
  const [clientId, setClientId] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const clients = useApi<{ clients: ClientRow[] }>(open && entitlements.clients ? '/clients' : null);

  useEffect(() => {
    if (open) {
      setName('');
      setUrl('');
      setIntervalValue(entitlements.minIntervalMinutes);
      setClientId('');
      setEnabled(true);
      setError(null);
    }
  }, [open, entitlements.minIntervalMinutes]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const result = await apiClient.post<{ website: WebsiteListItem }>('/websites', {
        name,
        url,
        intervalMinutes: interval,
        clientId: clientId || null,
        enabled,
      });
      await refresh();
      success(`${result.website.name} is now being monitored`);
      onCreated(result.website);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add this website');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add a website"
      description="We'll start checking it right away. You can fine-tune intervals later."
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="website-form" loading={saving} icon={!saving ? <Plus className="h-4 w-4" /> : undefined}>
            Add website
          </Button>
        </>
      }
    >
      <form id="website-form" onSubmit={submit} className="space-y-4">
        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-[13px] text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </div>
        )}
        <Input label="Website name" required value={name} onChange={(event) => setName(event.target.value)} placeholder="Acme Corp homepage" autoFocus />
        <Input
          label="URL"
          required
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="https://acme.com"
          leading={<Globe2 className="h-4 w-4" />}
          hint="Only public http/https URLs can be monitored."
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="Check interval" value={interval} onChange={(event) => setIntervalValue(Number(event.target.value))}>
            {INTERVALS.filter((value) => value >= entitlements.minIntervalMinutes).map((value) => (
              <option key={value} value={value}>
                {intervalLabel(value)}
              </option>
            ))}
          </Select>
          {entitlements.clients ? (
            <Select label="Client" value={clientId} onChange={(event) => setClientId(event.target.value)}>
              <option value="">No client</option>
              {clients.data?.clients.map((client) => (
                <option key={client.id} value={client.id}>
                  {client.name}
                </option>
              ))}
            </Select>
          ) : (
            <div className="rounded-lg border border-dashed border-ink-200 px-3 py-2 text-xs leading-5 text-ink-400 dark:border-ink-800 dark:text-ink-500">
              Client assignment is available on Professional.{' '}
              <Link to="/billing" className="link">
                View plans
              </Link>
            </div>
          )}
        </div>
        {entitlements.clients && clients.data?.clients.length === 0 && (
          <p className="text-xs text-ink-400 dark:text-ink-500">
            No clients yet.{' '}
            <Link to="/clients" className="link">
              Create one
            </Link>{' '}
            to group this site under a client.
          </p>
        )}
        <div className="rounded-lg border border-ink-200 px-3 py-2.5 dark:border-ink-800">
          <Toggle checked={enabled} onChange={setEnabled} label="Start monitoring immediately" description="You can pause checks at any time." />
        </div>
        <p className="text-[11px] leading-5 text-ink-400 dark:text-ink-500">
          Your {entitlements.planName} plan checks as often as every {entitlements.minIntervalMinutes} minute{entitlements.minIntervalMinutes === 1 ? '' : 's'} and keeps{' '}
          {entitlements.historyDays} days of history.
        </p>
      </form>
    </Modal>
  );
}
