'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { GdsStack, SectionPanel, SemanticButton } from '@sovereignsquad/gds-core/client';
import { notifyAdminError } from '@/components/admin/notify';
import type { ArchivedRow } from '@/lib/db/archive';

/** The deleted events or partners under their list, each with Restore (camera#812). Shown to global admins, and only when there is something to restore. */
export default function DeletedItemsPanel({ kind, items }: { kind: 'events' | 'partners'; items: ArchivedRow[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  if (items.length === 0) return null;

  const restore = async (id: string) => {
    setBusy(id);
    try {
      const response = await fetch(`/api/${kind}/${id}/restore`, { method: 'POST' });
      if (!response.ok) throw new Error((await response.json().catch(() => null))?.error || 'Try again.');
      router.refresh();
    } catch (error: unknown) {
      notifyAdminError({ title: 'Restore failed', message: error instanceof Error ? error.message : 'Try again.' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <SectionPanel title={`Deleted ${kind}`} description={`The newest deleted ${kind}. Restoring brings one back exactly as it was.`}>
      <GdsStack gap="sm">
        {items.map((item) => (
          <div key={item.id}>
            <strong>{item.name || 'Untitled'}</strong>
            {item.detail ? `, ${item.detail}` : ''}, deleted {item.deletedAt.slice(0, 10)}{' '}
            <SemanticButton action="restore" aria-label={`Restore ${item.name}`} loading={busy === item.id} disabled={busy !== null} onClick={() => void restore(item.id)}>
              Restore
            </SemanticButton>
          </div>
        ))}
      </GdsStack>
    </SectionPanel>
  );
}
