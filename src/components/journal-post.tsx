'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Modal, Field, ErrorNote } from './ui';
import { useToast } from './toast';
import { Plus, Trash2, Loader2, ScrollText } from 'lucide-react';
import { money, todayISO, round2 } from '@/lib/format';

interface Account {
  id: string;
  code: string;
  name: string;
  type: string;
}

export function JournalPost() {
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [date, setDate] = useState(todayISO());
  const [memo, setMemo] = useState('');
  const [lines, setLines] = useState([
    { account_id: '', debit: '', credit: '' },
    { account_id: '', debit: '', credit: '' },
  ]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || accounts.length) return;
    (async () => {
      try {
        const res = await fetch('/api/journal?limit=1');
        if (res.ok) {
          /* accounts come from a dedicated call */
        }
      } catch {
        /* ignore */
      }
      // fetch chart of accounts via reports endpoint shape
      try {
        const res = await fetch('/api/accounts');
        if (res.ok) {
          const data = await res.json();
          setAccounts(data.accounts || []);
        }
      } catch {
        /* ignore */
      }
    })();
  }, [open, accounts.length]);

  const totalDr = round2(lines.reduce((s, l) => s + (Number(l.debit) || 0), 0));
  const totalCr = round2(lines.reduce((s, l) => s + (Number(l.credit) || 0), 0));
  const balanced = totalDr > 0 && Math.abs(totalDr - totalCr) < 0.01;

  function update(i: number, patch: Partial<(typeof lines)[number]>) {
    setLines((ls) => ls.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));
  }

  async function post() {
    setError('');
    if (!memo.trim()) return setError('Memo is required');
    if (!balanced) return setError(`Entry must balance (Dr ${money(totalDr)} vs Cr ${money(totalCr)})`);
    setBusy(true);
    try {
      const res = await fetch('/api/journal', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          date,
          memo: memo.trim(),
          lines: lines
            .filter((l) => l.account_id && (Number(l.debit) || Number(l.credit)))
            .map((l) => ({
              account_id: l.account_id,
              debit: Number(l.debit) || 0,
              credit: Number(l.credit) || 0,
            })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not post entry');
      toast('success', 'Journal entry posted');
      setOpen(false);
      setMemo('');
      setLines([
        { account_id: '', debit: '', credit: '' },
        { account_id: '', debit: '', credit: '' },
      ]);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button className="btn-primary btn-sm" onClick={() => setOpen(true)}>
        <Plus size={14} /> Post journal entry
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Manual journal entry" wide>
        <div className="space-y-4">
          {error ? <ErrorNote>{error}</ErrorNote> : null}
          <div className="grid grid-cols-[160px_1fr] gap-3">
            <Field label="Date">
              <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label="Memo *">
              <input className="input" value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="e.g. Accrue February internet bill" />
            </Field>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <p className="label mb-0">Lines</p>
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() => setLines((l) => [...l, { account_id: '', debit: '', credit: '' }])}
              >
                <Plus size={13} /> Add line
              </button>
            </div>
            <div className="space-y-2">
              {lines.map((l, i) => (
                <div key={i} className="grid grid-cols-[1fr_110px_110px_32px] items-center gap-2">
                  <select
                    className="input py-2 text-sm"
                    value={l.account_id}
                    onChange={(e) => update(i, { account_id: e.target.value })}
                  >
                    <option value="">— Account —</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.code} · {a.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number" step="0.01" min="0"
                    className="input py-2 text-right text-sm"
                    placeholder="Debit"
                    value={l.debit}
                    onChange={(e) => update(i, { debit: e.target.value, credit: e.target.value ? '' : l.credit })}
                  />
                  <input
                    type="number" step="0.01" min="0"
                    className="input py-2 text-right text-sm"
                    placeholder="Credit"
                    value={l.credit}
                    onChange={(e) => update(i, { credit: e.target.value, debit: e.target.value ? '' : l.debit })}
                  />
                  <button
                    type="button"
                    className="text-ink-400 hover:text-rose-600 disabled:opacity-30"
                    disabled={lines.length <= 2}
                    onClick={() => setLines((ls) => ls.filter((_, idx) => idx !== i))}
                    aria-label="Remove line"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className={`flex items-center justify-between rounded-lg px-4 py-2.5 text-sm font-semibold ${
            balanced ? 'bg-emerald-50 text-emerald-700' : 'bg-ink-50 text-ink-600'
          }`}>
            <span className="flex items-center gap-1.5">
              <ScrollText size={14} /> {balanced ? 'Entry balances ✓' : 'Debits must equal credits'}
            </span>
            <span className="tabular-nums">
              Dr {money(totalDr)} · Cr {money(totalCr)}
            </span>
          </div>

          <div className="flex justify-end gap-2">
            <button className="btn-secondary" onClick={() => setOpen(false)}>Cancel</button>
            <button className="btn-primary" disabled={busy || !balanced} onClick={post}>
              {busy ? <Loader2 size={15} className="animate-spin" /> : <ScrollText size={15} />}
              Post entry
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}
