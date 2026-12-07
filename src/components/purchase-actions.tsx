'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useToast } from './toast';
import { ErrorNote } from './ui';
import { XCircle, Trash2, Loader2, Printer } from 'lucide-react';

/** Actions on a purchase bill: cancel (reverses journal + returns stock), delete, print. */
export function PurchaseActions({
  purchaseId,
  status,
}: {
  purchaseId: string;
  status: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function act(kind: 'cancel' | 'delete') {
    if (kind === 'delete' && !window.confirm('Delete this purchase permanently? The journal entry will be reversed and stock returned.')) return;
    if (kind === 'cancel' && !window.confirm('Cancel this purchase? The accounting entry will be reversed and stock returned.')) return;
    setBusy(true);
    setError('');
    try {
      const res =
        kind === 'cancel'
          ? await fetch(`/api/purchases/${purchaseId}`, {
              method: 'PATCH',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ action: 'cancel' }),
            })
          : await fetch(`/api/purchases/${purchaseId}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Action failed');
      toast('success', kind === 'cancel' ? 'Purchase cancelled — journal reversed, stock returned' : 'Purchase deleted');
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
      toast('error', (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const cancelled = status === 'CANCELLED';

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button className="btn-secondary btn-sm" onClick={() => window.print()}>
        <Printer size={14} /> Print
      </button>
      {!cancelled && (
        <button className="btn-secondary btn-sm" disabled={busy} onClick={() => act('cancel')}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : <XCircle size={14} />} Cancel purchase
        </button>
      )}
      <button className="btn-danger btn-sm" disabled={busy} onClick={() => act('delete')}>
        <Trash2 size={14} /> Delete
      </button>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
    </div>
  );
}
