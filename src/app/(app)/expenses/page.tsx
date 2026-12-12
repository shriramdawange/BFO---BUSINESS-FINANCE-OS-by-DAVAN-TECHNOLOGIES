'use client';

import { useCallback, useEffect, useState } from 'react';
import { PageHeader, Card, Badge } from '@/components/ui';
import { useToast } from '@/components/toast';
import { money } from '@/lib/format';
import { Plus, Loader2, Undo2, Wallet, TrendingUp } from 'lucide-react';

interface Expense {
  id: string;
  spent_date: string;
  category_code: string;
  category_name: string;
  amount: number;
  mode: string;
  payee: string | null;
  note: string | null;
  status: string;
}
interface Category {
  code: string;
  name: string;
}
interface Data {
  month: string;
  expenses: Expense[];
  totals: Array<{ category_code: string; category_name: string; total: number }>;
  total: number;
  count: number;
  categories: Category[];
}

const MODES = ['CASH', 'BANK', 'UPI'];

export default function ExpensesPage() {
  const { toast } = useToast();
  const [data, setData] = useState<Data | null>(null);
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reversing, setReversing] = useState('');
  const [form, setForm] = useState({
    spent_date: new Date().toISOString().slice(0, 10),
    category_code: '5100',
    amount: '',
    mode: 'CASH',
    payee: '',
    note: '',
  });

  const load = useCallback(async (m: string) => {
    try {
      const res = await fetch(`/api/expenses?month=${m}`);
      if (!res.ok) throw new Error('Could not load expenses');
      setData((await res.json()) as Data);
    } catch (e) {
      toast('error', (e as Error).message);
    }
  }, [toast]);

  useEffect(() => {
    load(month);
  }, [month, load]);

  async function save() {
    setBusy(true);
    try {
      const res = await fetch('/api/expenses', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...form,
          amount: Number(form.amount),
          payee: form.payee || null,
          note: form.note || null,
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Could not record expense');
      toast('success', 'Expense recorded — posted to your books');
      setShowForm(false);
      setForm({ ...form, amount: '', payee: '', note: '' });
      load(month);
    } catch (e) {
      toast('error', (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function reverse(id: string) {
    if (!confirm('Reverse this expense? A reversing journal entry will be posted (history is kept).')) return;
    setReversing(id);
    try {
      const res = await fetch(`/api/expenses/${id}`, { method: 'DELETE' });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Could not reverse');
      toast('success', 'Expense reversed');
      load(month);
    } catch (e) {
      toast('error', (e as Error).message);
    } finally {
      setReversing('');
    }
  }

  const monthLabel = new Date(`${month}-02T00:00:00`).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
  });

  return (
    <div>
      <PageHeader
        title="Expenses"
        subtitle="Record business spend — rent, salaries, marketing, fees. Every expense posts a double-entry journal (Dr expense / Cr cash-bank) and flows straight into your P&L."
        actions={
          <div className="flex items-center gap-2">
            <input
              type="month"
              className="input w-auto py-2"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
            />
            <button className="btn-primary" onClick={() => setShowForm(!showForm)}>
              <Plus size={16} /> Record expense
            </button>
          </div>
        }
      />

      {showForm ? (
        <Card className="mb-5 p-5">
          <h2 className="mb-4 text-sm font-bold text-ink-800">New expense · {monthLabel}</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <label className="block">
              <span className="label">Date</span>
              <input
                type="date"
                className="input"
                value={form.spent_date}
                onChange={(e) => setForm({ ...form, spent_date: e.target.value })}
              />
            </label>
            <label className="block">
              <span className="label">Category</span>
              <select
                className="input"
                value={form.category_code}
                onChange={(e) => setForm({ ...form, category_code: e.target.value })}
              >
                {(data?.categories || []).map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="label">Amount (₹)</span>
              <input
                type="number"
                min="0"
                step="0.01"
                className="input"
                placeholder="0.00"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
              />
            </label>
            <label className="block">
              <span className="label">Paid via</span>
              <select className="input" value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })}>
                {MODES.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="label">Payee</span>
              <input
                className="input"
                placeholder="e.g. Landlord, Adobe"
                value={form.payee}
                onChange={(e) => setForm({ ...form, payee: e.target.value })}
              />
            </label>
            <label className="block">
              <span className="label">Note</span>
              <input
                className="input"
                placeholder="Optional reference"
                value={form.note}
                onChange={(e) => setForm({ ...form, note: e.target.value })}
              />
            </label>
          </div>
          <div className="mt-4 flex gap-2">
            <button className="btn-primary" disabled={busy || !Number(form.amount)} onClick={save}>
              {busy ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />} Save & post
            </button>
            <button className="btn-ghost" onClick={() => setShowForm(false)}>
              Cancel
            </button>
          </div>
        </Card>
      ) : null}

      {/* Summary strip */}
      <div className="mb-5 grid gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-ink-200 bg-white p-4">
          <p className="text-[11px] font-bold uppercase tracking-widest text-ink-400">Spent this month</p>
          <p className="mt-1 text-xl font-extrabold tabular-nums text-ink-900">{money(data?.total || 0)}</p>
          <p className="mt-0.5 text-xs text-ink-500">{data?.count || 0} entries</p>
        </div>
        {(data?.totals || []).slice(0, 3).map((t) => (
          <div key={t.category_code} className="rounded-2xl border border-ink-200 bg-white p-4">
            <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-ink-400">
              <TrendingUp size={11} /> {t.category_name}
            </p>
            <p className="mt-1 text-xl font-extrabold tabular-nums text-ink-900">{money(t.total)}</p>
          </div>
        ))}
      </div>

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-ink-100 px-5 py-4">
          <h2 className="flex items-center gap-2 text-sm font-bold text-ink-800">
            <Wallet size={15} className="text-brand-600" /> {monthLabel}
          </h2>
          <Badge tone="gray">{data?.expenses.length || 0} records</Badge>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="th">
                <th className="text-left">Date</th>
                <th className="text-left">Category</th>
                <th className="text-left">Payee</th>
                <th className="text-left">Mode</th>
                <th className="text-right">Amount</th>
                <th className="text-right">Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {(data?.expenses || []).map((e) => (
                <tr key={e.id} className="border-b border-ink-100 last:border-0 hover:bg-ink-50/60">
                  <td className="td whitespace-nowrap">{e.spent_date}</td>
                  <td className="td font-semibold text-ink-800">{e.category_name}</td>
                  <td className="td text-ink-600">{e.payee || '—'}</td>
                  <td className="td">
                    <span className="rounded bg-ink-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-ink-600">
                      {e.mode}
                    </span>
                  </td>
                  <td className="td text-right font-bold tabular-nums text-ink-900">{money(e.amount)}</td>
                  <td className="td text-right">
                    <Badge tone={e.status === 'POSTED' ? 'green' : 'gray'}>{e.status}</Badge>
                  </td>
                  <td className="td text-right">
                    {e.status === 'POSTED' ? (
                      <button
                        onClick={() => reverse(e.id)}
                        disabled={reversing === e.id}
                        className="rounded-lg px-2 py-1 text-xs font-semibold text-ink-500 hover:bg-ink-100 hover:text-rose-600"
                        title="Reverse with a journal entry"
                      >
                        {reversing === e.id ? <Loader2 size={13} className="animate-spin" /> : <Undo2 size={13} />}
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
              {!data?.expenses.length ? (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center text-sm text-ink-400">
                    No expenses in {monthLabel} yet — record your first one.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
