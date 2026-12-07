'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useToast } from './toast';
import { Loader2, RotateCcw } from 'lucide-react';

export function ResetDemo() {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  async function reset() {
    if (
      !confirm(
        'Reset ALL demo data? Every invoice, journal entry and task will be replaced with a fresh seeded dataset. You will be signed out if your account is removed.',
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/dev/reset', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Reset failed');
      toast('success', 'Demo data restored — refreshing…');
      setTimeout(() => {
        router.push('/dashboard');
        router.refresh();
      }, 600);
    } catch (e) {
      toast('error', (e as Error).message);
      setBusy(false);
    }
  }

  return (
    <button className="btn-danger btn-sm" disabled={busy} onClick={reset}>
      {busy ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />}
      Reset demo data
    </button>
  );
}
