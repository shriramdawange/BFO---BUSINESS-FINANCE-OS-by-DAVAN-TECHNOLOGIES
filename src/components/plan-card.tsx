'use client';

import { useState } from 'react';
import { useToast } from '@/components/toast';
import { Badge } from '@/components/ui';
import { Check, Loader2, Zap } from 'lucide-react';

interface Snapshot {
  plan: { code: string; label: string; blurb: string; ocrPerMonth: number; staffSeats: number; warehouses: number };
  ocr: { used: number; limit: number; period: string };
  seats: { used: number; limit: number };
  warehouses: { used: number; limit: number };
}

function Bar({ label, used, limit }: { label: string; used: number; limit: number }) {
  const pctv = Math.min(100, Math.round((used / Math.max(1, limit)) * 100));
  const danger = pctv >= 90;
  return (
    <div>
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-ink-600">{label}</span>
        <span className={`font-semibold tabular-nums ${danger ? 'text-rose-600' : 'text-ink-800'}`}>
          {used} / {limit > 9999 ? '∞' : limit}
        </span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-ink-100">
        <div
          className={`h-full rounded-full ${danger ? 'bg-rose-500' : 'bg-brand-500'}`}
          style={{ width: `${pctv}%` }}
        />
      </div>
    </div>
  );
}

/** Subscription plan card: entitlement usage + owner plan switcher. */
export function PlanCard({ snapshot, canManage }: { snapshot: Snapshot; canManage: boolean }) {
  const { toast } = useToast();
  const [snap, setSnap] = useState(snapshot);
  const [busy, setBusy] = useState('');

  async function switchPlan(code: string) {
    if (code === snap.plan.code || busy) return;
    setBusy(code);
    try {
      const res = await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ plan: code }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not change plan');
      toast('success', `Plan changed to ${data.plan.label}`);
      window.location.reload();
    } catch (e) {
      toast('error', (e as Error).message);
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="rounded-2xl border border-ink-200 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-widest text-ink-400">Subscription plan</p>
          <div className="mt-1.5 flex items-center gap-2">
            <span className="text-lg font-extrabold text-ink-900">{snap.plan.label}</span>
            <Badge tone="indigo">
              <Zap size={11} /> Active
            </Badge>
          </div>
          <p className="mt-1 text-xs text-ink-500">{snap.plan.blurb}</p>
        </div>
        {canManage ? (
          <div className="flex flex-wrap gap-1.5">
            {(['GO', 'PLUS', 'PRO'] as const).map((code) => (
              <button
                key={code}
                onClick={() => switchPlan(code)}
                disabled={!!busy || code === snap.plan.code}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors ${
                  code === snap.plan.code
                    ? 'bg-brand-600 text-ink-900'
                    : 'border border-ink-200 bg-white text-ink-600 hover:bg-ink-50'
                }`}
              >
                {busy === code ? <Loader2 size={12} className="animate-spin" /> : code === snap.plan.code ? <Check size={12} className="inline -mt-0.5" /> : null}{' '}
                {code}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <Bar label="OCR bills this month" used={snap.ocr.used} limit={snap.ocr.limit} />
        <Bar label="Staff seats" used={snap.seats.used} limit={snap.seats.limit} />
        <Bar label="Warehouses" used={snap.warehouses.used} limit={snap.warehouses.limit} />
      </div>
      <p className="mt-3 text-[11px] text-ink-400">
        Limits are enforced by the backend. Quotas reset monthly · switching plans never deletes data.
      </p>
    </div>
  );
}
