'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useToast } from './toast';
import { CheckCircle2, Loader2, Send } from 'lucide-react';

export function FilingActions({ period, kind }: { period: string; kind: 'GSTR1' | 'GSTR3B' }) {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState<'ready' | 'file' | null>(null);

  async function act(action: 'ready' | 'file') {
    if (action === 'file' && !confirm(`Confirm that ${kind} for ${period} has already been submitted through the GST portal or authorised GSP. DAVAN only records your manual confirmation; it does not submit the return.`)) {
      return;
    }
    setBusy(action);
    try {
      const res = await fetch('/api/gst/filings', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ period, kind, action }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed');
      toast('success', action === 'file' ? `Manual filing confirmation recorded for ${kind} ${period}` : `${kind} marked ready`);
      router.refresh();
    } catch (e) {
      toast('error', (e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <span className="inline-flex gap-1.5 no-print">
      <button className="btn-secondary btn-sm" disabled={!!busy} onClick={() => act('ready')}>
        {busy === 'ready' ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />} Mark ready
      </button>
      <button className="btn-primary btn-sm" disabled={!!busy} onClick={() => act('file')}>
        {busy === 'file' ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />} Record manual filing
      </button>
    </span>
  );
}
