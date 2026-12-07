import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronRight, Plus, Users } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { useApi } from '../lib/hooks';
import type { ClientRow } from '../lib/types';
import { Badge, Button, Card, EmptyState, ErrorState, PageHeader, Skeleton } from '../components/ui';
import { ClientFormModal } from '../components/ClientFormModal';
import { UpgradeNotice } from '../components/UpgradeNotice';

export function ClientsPage() {
  const { me } = useAuth();
  const navigate = useNavigate();
  const clients = useApi<{ clients: ClientRow[] }>(me?.entitlements.clients ? '/clients' : null);
  const [formOpen, setFormOpen] = useState(false);
  if (!me) return null;

  if (!me.entitlements.clients) {
    return (
      <div>
        <PageHeader title="Clients" description="Keep every client's websites, incidents and reports together." />
        <UpgradeNotice
          title="Client management is a Professional feature"
          description="On Professional and Agency plans you can group websites by client, generate client-specific reports and share branded status pages."
          features={[
            'Group monitored websites under each client',
            'Client-level uptime and incident history',
            'Generate a PDF maintenance report per client',
            'Associate public status pages with client sites',
          ]}
          icon={<Users className="h-5 w-5" />}
        />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Clients"
        description="The people and businesses whose websites you maintain."
        actions={<Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setFormOpen(true)}>New client</Button>}
      />

      <Card className="overflow-hidden">
        {clients.loading && !clients.data ? (
          <div className="space-y-3 p-5">{Array.from({ length: 4 }).map((_, index) => <Skeleton key={index} className="h-12" />)}</div>
        ) : clients.error ? (
          <div className="p-5"><ErrorState message={clients.error} onRetry={clients.refetch} /></div>
        ) : clients.data?.clients.length === 0 ? (
          <EmptyState
            icon={<Users className="h-5 w-5" />}
            title="No clients yet"
            description="Create a client, then assign websites to them while adding or editing a site."
            action={<Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setFormOpen(true)}>Create your first client</Button>}
          />
        ) : (
          <div className="divide-y divide-ink-100 dark:divide-ink-800/80">
            {clients.data?.clients.map((client) => (
              <Link key={client.id} to={`/clients/${client.id}`} className="group flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-ink-50/70 dark:hover:bg-ink-800/30">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink-100 text-[12px] font-semibold text-ink-600 dark:bg-ink-800 dark:text-ink-300">
                  {client.name.slice(0, 2).toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-[13px] font-medium text-ink-800 dark:text-ink-100">{client.name}</span>
                    {client.company && <span className="hidden truncate text-[11px] text-ink-400 sm:inline">{client.company}</span>}
                  </div>
                  <div className="truncate text-[11px] text-ink-400 dark:text-ink-500">{client.email ?? client.contactName ?? 'No contact details'}</div>
                </div>
                {!!client.openIncidents && <Badge tone="danger">{client.openIncidents} open incident{client.openIncidents === 1 ? '' : 's'}</Badge>}
                <Badge>{client.websiteCount ?? 0} website{(client.websiteCount ?? 0) === 1 ? '' : 's'}</Badge>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-300 transition group-hover:text-ink-500 dark:text-ink-600" />
              </Link>
            ))}
          </div>
        )}
      </Card>

      <ClientFormModal open={formOpen} onClose={() => setFormOpen(false)} onSaved={(client) => { clients.refetch(); navigate(`/clients/${client.id}`); }} />
    </div>
  );
}
