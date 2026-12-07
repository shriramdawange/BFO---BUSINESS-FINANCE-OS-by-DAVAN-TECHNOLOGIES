'use client';

import React, { useMemo, useState } from 'react';
import { fmtDate } from '@/lib/format';
import { Search, History } from 'lucide-react';

interface Entry {
  id: string;
  user_name: string | null;
  action: string;
  entity: string | null;
  entity_id: string | null;
  details: string | null;
  created_at: string;
}

const ACTION_TONES: Record<string, string> = {
  LOGIN: 'bg-ink-100 text-ink-600',
  INVOICE_CREATED: 'bg-sky-50 text-sky-700',
  INVOICE_SENT: 'bg-brand-50 text-brand-700',
  INVOICE_CANCELLED: 'bg-rose-50 text-rose-700',
  INVOICE_DELETED: 'bg-rose-50 text-rose-700',
  PAYMENT_RECEIVED: 'bg-emerald-50 text-emerald-700',
  PAYMENT_MADE: 'bg-emerald-50 text-emerald-700',
  PURCHASE_CREATED: 'bg-violet-50 text-violet-700',
  OCR_PURCHASE_CAPTURED: 'bg-violet-50 text-violet-700',
  JOURNAL_POSTED: 'bg-amber-50 text-amber-700',
  GST_RETURN_FILED: 'bg-emerald-50 text-emerald-700',
  ITC_RECONCILIATION_RUN: 'bg-amber-50 text-amber-700',
  MEMBER_INVITED: 'bg-brand-50 text-brand-700',
  MEMBER_ROLE_CHANGED: 'bg-brand-50 text-brand-700',
  MEMBER_REMOVED: 'bg-rose-50 text-rose-700',
  DEMO_DATA_RESET: 'bg-rose-50 text-rose-700',
};

export function AuditTrail({ entries }: { entries: Entry[] }) {
  const [q, setQ] = useState('');
  const filtered = useMemo(() => {
    if (!q) return entries;
    const s = q.toLowerCase();
    return entries.filter((e) =>
      `${e.action} ${e.user_name || ''} ${e.entity || ''} ${e.details || ''}`.toLowerCase().includes(s),
    );
  }, [entries, q]);

  return (
    <div>
      <div className="border-b border-ink-100 px-5 py-2.5">
        <div className="relative">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-400" />
          <input
            className="input py-1.5 pl-8 text-sm"
            placeholder="Filter events…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
      </div>
      <ul className="max-h-[560px] divide-y divide-ink-100 overflow-y-auto">
        {filtered.map((e) => (
          <li key={e.id} className="px-5 py-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${ACTION_TONES[e.action] || 'bg-ink-100 text-ink-600'}`}>
                    {e.action.replace(/_/g, ' ')}
                  </span>
                  <span className="text-xs font-semibold text-ink-700">{e.user_name || 'system'}</span>
                </div>
                {e.details ? (
                  <p className="mt-1 line-clamp-2 font-mono text-[11px] text-ink-400">{e.details}</p>
                ) : null}
              </div>
              <span className="shrink-0 text-[11px] text-ink-400">{fmtDate(e.created_at)}</span>
            </div>
          </li>
        ))}
        {!filtered.length ? (
          <li className="flex flex-col items-center py-10 text-center text-ink-400">
            <History size={26} className="mb-2" />
            <p className="text-sm">No events match.</p>
          </li>
        ) : null}
      </ul>
    </div>
  );
}
