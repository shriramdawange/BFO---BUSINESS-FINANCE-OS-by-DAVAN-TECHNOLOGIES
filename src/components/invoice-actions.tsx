'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useToast } from './toast';
import { Modal, Field, ErrorNote } from './ui';
import { Send, Banknote, XCircle, Loader2, Printer } from 'lucide-react';
import { todayISO } from '@/lib/format';

export function InvoiceActions({
  invoiceId,
  status,
  outstanding,
}: {
  invoiceId: string;
  status: string;
  outstanding: number;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [amount, setAmount] = useState(String(outstanding > 0 ? outstanding.toFixed(2) : ''));
  const [mode, setMode] = useState('UPI');
  const [refNo, setRefNo] = useState('');
  const [payDate, setPayDate] = useState(todayISO());
  const [error, setError] = useState('');

  async function act(path: string, body?: unknown, success = 'Done') {
    setBusy(true);
    setError('');
    try {
      const res = await fetch(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body ?? {}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Action failed');
      toast('success', success);
      setPayOpen(false);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
      toast('error', (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2 no-print">
      <button className="btn-secondary btn-sm" onClick={() => window.print()}>
        <Printer size={14} /> Print
      </button>
      {status === 'DRAFT' ? (
        <button
          className="btn-primary btn-sm"
          disabled={busy}
          onClick={() => act(`/api/invoices/${invoiceId}/send`, {}, 'Invoice sent & posted to books')}
        >
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Send invoice
        </button>
      ) : null}
      {['SENT', 'PARTIAL', 'OVERDUE'].includes(status) && outstanding > 0 ? (
        <button className="btn-primary btn-sm" onClick={() => setPayOpen(true)} disabled={busy}>
          <Banknote size={14} /> Record payment
        </button>
      ) : null}
      {status !== 'CANCELLED' ? (
        <button
          className="btn-ghost btn-sm text-rose-600 hover:bg-rose-50"
          disabled={busy}
          onClick={() => {
            if (confirm('Cancel this invoice? The journal entry will be reversed and stock restored.')) {
              act(`/api/invoices/${invoiceId}`, { action: 'cancel' }, 'Invoice cancelled');
            }
          }}
        >
          <XCircle size={14} /> Cancel
        </button>
      ) : null}

      <Modal open={payOpen} onClose={() => setPayOpen(false)} title="Record payment received">
        <div className="space-y-4">
          {error ? <ErrorNote>{error}</ErrorNote> : null}
          <Field label="Amount (₹)" hint={`Outstanding: ₹${outstanding.toFixed(2)}`}>
            <input
              type="number"
              step="0.01"
              min="0.01"
              max={outstanding}
              className="input text-right"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Mode">
              <select className="input" value={mode} onChange={(e) => setMode(e.target.value)}>
                {['UPI', 'BANK', 'CASH', 'CHEQUE', 'CARD'].map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </Field>
            <Field label="Date">
              <input type="date" className="input" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
            </Field>
          </div>
          <Field label="Reference / UTR">
            <input className="input" value={refNo} onChange={(e) => setRefNo(e.target.value)} placeholder="Optional" />
          </Field>
          <div className="flex justify-end gap-2">
            <button className="btn-secondary" onClick={() => setPayOpen(false)}>Cancel</button>
            <button
              className="btn-primary"
              disabled={busy}
              onClick={() =>
                act(
                  `/api/invoices/${invoiceId}/pay`,
                  { amount: Number(amount), mode, ref_no: refNo || null, paid_date: payDate },
                  'Payment recorded',
                )
              }
            >
              {busy ? <Loader2 size={15} className="animate-spin" /> : <Banknote size={15} />}
              Record payment
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
