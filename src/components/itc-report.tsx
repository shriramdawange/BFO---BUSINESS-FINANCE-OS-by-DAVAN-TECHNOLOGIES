'use client';

import React, { useMemo, useState } from 'react';
import { Card, Badge, StatusBadge } from './ui';
import { money, fmtDate, periodLabel } from '@/lib/format';
import { CheckCircle2, AlertTriangle, Search, Download } from 'lucide-react';

interface ItcRow {
  status: string;
  invoice_no: string;
  invoice_date: string;
  supplier_name: string;
  supplier_gstin: string;
  books_tax: number;
  gstr2b_tax: number;
  diff: number;
}

interface Report {
  period: string;
  periodLabel: string;
  rows: ItcRow[];
  matched: { count: number; amount: number };
  mismatched: { count: number; amount: number };
  onlyBooks: { count: number; amount: number };
  only2b: { count: number; amount: number };
  score: number;
  totalItcBooks: number;
  totalItc2b: number;
}

export function ItcReport({ report }: { report: Report }) {
  const [filter, setFilter] = useState('ALL');
  const [q, setQ] = useState('');

  const rows = useMemo(() => {
    return report.rows.filter((r) => {
      if (filter !== 'ALL' && r.status !== filter) return false;
      if (q && !`${r.invoice_no} ${r.supplier_name} ${r.supplier_gstin}`.toLowerCase().includes(q.toLowerCase())) return false;
      return true;
    });
  }, [report.rows, filter, q]);

  const scoreTone = report.score >= 90 ? 'green' : report.score >= 70 ? 'amber' : 'red';

  function exportCsv() {
    const header = ['Status', 'Invoice', 'Date', 'Supplier', 'GSTIN', 'Books tax', 'GSTR2B tax', 'Difference'];
    const body = report.rows.map((r) =>
      [r.status, r.invoice_no, r.invoice_date, r.supplier_name, r.supplier_gstin, r.books_tax, r.gstr2b_tax, r.diff].join(','),
    );
    const blob = new Blob([[header.join(','), ...body].join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `itc-recon-${report.period}.csv`;
    a.click();
  }

  const FILTERS = [
    ['ALL', 'All'],
    ['MATCHED', 'Matched'],
    ['AMOUNT_MISMATCH', 'Amount mismatch'],
    ['IN_BOOKS_NOT_2B', 'In books, not 2B'],
    ['IN_2B_NOT_BOOKS', 'In 2B, not books'],
  ];

  return (
    <div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Card className="p-4">
          <p className="text-[10px] font-bold uppercase tracking-wide text-ink-400">Match score</p>
          <p className={`mt-1 text-2xl font-black ${scoreTone === 'green' ? 'text-emerald-600' : scoreTone === 'amber' ? 'text-amber-600' : 'text-rose-600'}`}>
            {report.score}%
          </p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-ink-100">
            <div
              className={`h-full ${scoreTone === 'green' ? 'bg-emerald-500' : scoreTone === 'amber' ? 'bg-amber-500' : 'bg-rose-500'}`}
              style={{ width: `${report.score}%` }}
            />
          </div>
        </Card>
        <Card className="p-4">
          <p className="text-[10px] font-bold uppercase tracking-wide text-ink-400">Matched</p>
          <p className="mt-1 text-2xl font-black text-emerald-600">{report.matched.count}</p>
          <p className="text-[11px] text-ink-400">{money(report.matched.amount)} credit safe</p>
        </Card>
        <Card className="p-4">
          <p className="text-[10px] font-bold uppercase tracking-wide text-ink-400">Amount mismatch</p>
          <p className="mt-1 text-2xl font-black text-amber-600">{report.mismatched.count}</p>
          <p className="text-[11px] text-ink-400">{money(report.mismatched.amount)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-[10px] font-bold uppercase tracking-wide text-ink-400">In books, not 2B</p>
          <p className="mt-1 text-2xl font-black text-rose-600">{report.onlyBooks.count}</p>
          <p className="text-[11px] text-ink-400">credit at risk</p>
        </Card>
        <Card className="p-4">
          <p className="text-[10px] font-bold uppercase tracking-wide text-ink-400">In 2B, not books</p>
          <p className="mt-1 text-2xl font-black text-violet-600">{report.only2b.count}</p>
          <p className="text-[11px] text-ink-400">unclaimed credit</p>
        </Card>
      </div>

      {report.mismatched.count + report.onlyBooks.count + report.only2b.count === 0 ? (
        <Card className="mt-4 flex items-start gap-3 border-emerald-200 bg-emerald-50 p-4">
          <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-emerald-600" />
          <div>
            <p className="text-sm font-bold text-emerald-800">Perfect reconciliation for {periodLabel(report.period)}</p>
            <p className="text-xs text-emerald-700">
              Every purchase invoice matches GSTR-2B — {money(report.totalItcBooks)} of input credit is fully claimable.
            </p>
          </div>
        </Card>
      ) : (
        <Card className="mt-4 flex items-start gap-3 border-amber-200 bg-amber-50 p-4">
          <AlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-600" />
          <div>
            <p className="text-sm font-bold text-amber-800">
              {report.rows.length - report.matched.count} of {report.rows.length} invoices need attention
            </p>
            <p className="text-xs text-amber-700">
              Books ITC {money(report.totalItcBooks)} vs GSTR-2B {money(report.totalItc2b)} —{' '}
              {report.onlyBooks.count > 0 && `chase ${report.onlyBooks.count} suppliers who haven't filed, `}
              {report.only2b.count > 0 && `book ${report.only2b.count} missing invoices, `}
              resolve mismatches before filing to protect your credit.
            </p>
          </div>
        </Card>
      )}

      <div className="mt-4 mb-3 flex flex-wrap items-center gap-2 no-print">
        {FILTERS.map(([id, label]) => (
          <button
            key={id}
            onClick={() => setFilter(id)}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
              filter === id ? 'bg-brand-600 text-white' : 'border border-ink-200 bg-white text-ink-600'
            }`}
          >
            {label}
          </button>
        ))}
        <div className="relative ml-auto">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-400" />
          <input
            className="input w-48 py-1.5 pl-8 text-sm"
            placeholder="Search invoice / supplier"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <button className="btn-secondary btn-sm" onClick={exportCsv}>
          <Download size={13} /> CSV
        </button>
      </div>

      <Card className="overflow-x-auto">
        <table className="w-full min-w-[820px]">
          <thead>
            <tr className="border-b border-ink-200">
              <th className="th">Status</th>
              <th className="th">Invoice</th>
              <th className="th">Date</th>
              <th className="th">Supplier</th>
              <th className="th text-right">Books ITC</th>
              <th className="th text-right">GSTR-2B</th>
              <th className="th text-right">Difference</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {rows.map((r, i) => (
              <tr key={i} className="hover:bg-ink-50/70">
                <td className="td"><StatusBadge status={r.status} /></td>
                <td className="td font-mono text-xs font-semibold text-ink-800">{r.invoice_no}</td>
                <td className="td whitespace-nowrap">{fmtDate(r.invoice_date)}</td>
                <td className="td">
                  <p className="font-medium text-ink-800">{r.supplier_name}</p>
                  <p className="font-mono text-[11px] text-ink-400">{r.supplier_gstin || '—'}</p>
                </td>
                <td className="td text-right tabular-nums">{money(r.books_tax)}</td>
                <td className="td text-right tabular-nums">{money(r.gstr2b_tax)}</td>
                <td className={`td text-right font-bold tabular-nums ${r.diff === 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                  {r.diff === 0 ? '✓' : money(r.diff)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length ? (
          <p className="px-5 py-10 text-center text-sm text-ink-400">No rows match this filter.</p>
        ) : null}
      </Card>

      <p className="mt-3 text-xs text-ink-400">
        <Badge tone="indigo">AI-assisted</Badge>{' '}
        Matching runs on invoice number + supplier GSTIN + tax amount, with fuzzy tolerance for rounding.
      </p>
    </div>
  );
}
