import { useEffect, useState, type FormEvent } from 'react';
import { Button, Input, Modal, Textarea } from './ui';
import { apiClient } from '../lib/api';
import { useToast } from '../lib/toast';
import type { ClientRow } from '../lib/types';

export function ClientFormModal({
  open,
  onClose,
  client,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  client?: ClientRow | null;
  onSaved: (client: ClientRow) => void;
}) {
  const { success } = useToast();
  const [form, setForm] = useState({ name: '', company: '', contactName: '', email: '', phone: '', notes: '' });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm({
      name: client?.name ?? '',
      company: client?.company ?? '',
      contactName: client?.contactName ?? '',
      email: client?.email ?? '',
      phone: client?.phone ?? '',
      notes: client?.notes ?? '',
    });
    setError(null);
  }, [open, client]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const payload = {
        name: form.name,
        company: form.company || null,
        contactName: form.contactName || null,
        email: form.email || null,
        phone: form.phone || null,
        notes: form.notes || null,
      };
      const result = client
        ? await apiClient.patch<{ client: ClientRow }>(`/clients/${client.id}`, payload)
        : await apiClient.post<{ client: ClientRow }>('/clients', payload);
      success(client ? 'Client updated' : 'Client created');
      onSaved(result.client);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save this client');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={client ? 'Edit client' : 'New client'}
      description="Group websites under a client to keep reports and status pages tidy."
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" form="client-form" loading={saving}>{client ? 'Save changes' : 'Create client'}</Button>
        </>
      }
    >
      <form id="client-form" onSubmit={submit} className="space-y-4">
        {error && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-[13px] text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">{error}</div>}
        <Input label="Client name" required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Acme Corporation" />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Company" value={form.company} onChange={(event) => setForm({ ...form, company: event.target.value })} />
          <Input label="Contact person" value={form.contactName} onChange={(event) => setForm({ ...form, contactName: event.target.value })} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Email" type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
          <Input label="Phone" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} />
        </div>
        <Textarea label="Notes" value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} placeholder="Domain registrar, hosting provider, renewal details…" />
      </form>
    </Modal>
  );
}
