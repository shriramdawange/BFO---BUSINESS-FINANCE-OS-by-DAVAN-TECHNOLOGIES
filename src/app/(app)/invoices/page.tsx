import Link from 'next/link';
import { db } from '@/lib/db';
import { getAuth, resolveOrgId } from '@/lib/auth';
import { ensureSeeded } from '@/lib/bootstrap';
import { money, fmtDate, todayISO } from '@/lib/format';
import { effectiveStatus } from '@/lib/gst';
import { PageHeader, StatusBadge, EmptyState } from '@/components/ui';
import { ReceiptText, Plus, Search } from 'lucide-react';

export const dynamic = 'force-dynamic';

const FILTERS = ['ALL', 'DRAFT', 'SENT', 'PARTIAL', 'PAID', 'OVERDUE', 'CANCELLED'];

export default async function InvoicesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string }>;
}) {
  await ensureSeeded();
  const auth = await getAuth();
  if (!auth) return null;
  const orgId = await resolveOrgId(auth, new URL('/invoices', 'http://internal'));
  if (!orgId) return null;
  const sp = await searchParams;
  const status = sp.status || 'ALL';
  const q = (sp.q || '').trim();

  let sql = `SELECT i.*, (SELECT COUNT(*) FROM invoice_items WHERE invoice_id = i.id) AS item_count
             FROM invoices i WHERE i.org_id = ?`;
  const args: any[] = [orgId];
  if (status === 'OVERDUE') {
    sql += ` AND i.status IN ('SENT','PARTIAL') AND i.due_date < ? AND i.amount_paid < i.total`;
    args.push(todayISO());
  } else if (status !== 'ALL') {
    sql += ' AND i.status = ?';
    args.push(status);
  }
  if (q) {
    sql += ' AND (i.number LIKE ? OR i.customer_name LIKE ?)';
    args.push(`%${q}%`, `%${q}%`);
  }
  sql += ' ORDER BY i.issue_date DESC, i.rowid DESC LIMIT 300';
  const rows = db.prepare(sql).all(...args) as Array<Record<string, any>>;

  const totals = rows.reduce(
    (acc, r) => ({
      count: acc.count + 1,
      amount: acc.amount + Number(r.total),
      due: acc.due + (['SENT', 'PARTIAL'].includes(r.status) ? Number(r.total) - Number(r.amount_paid) : 0),
    }),
    { count: 0, amount: 0, due: 0 },
  );

  return (
    <div>
      <PageHeader
        title="Sales invoices"
        subtitle={`${totals.count} invoices · ${money(totals.amount)} billed · ${money(totals.due)} outstanding`}
        actions={
          <Link href="/invoices/new" className="btn-primary btn-sm">
            <Plus size={15} /> New invoice
          </Link>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-3 no-print">
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <Link
              key={f}
              href={f === 'ALL' ? '/invoices' : `/invoices?status=${f}`}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                status === f
                  ? 'bg-brand-600 text-white shadow-sm'
                  : 'border border-ink-200 bg-white text-ink-600 hover:border-ink-300'
              }`}
            >
              {f === 'ALL' ? 'All' : f.replace('_', ' ')}
            </Link>
          ))}
        </div>
        <form className="ml-auto relative" action="/invoices" method="GET">
          {status !== 'ALL' ? <input type="hidden" name="status" value={status} /> : null}
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
          <input
            name="q"
            defaultValue={q}
            placeholder="Search number or customer…"
            className="input w-56 pl-9 py-2"
          />
        </form>
      </div>

      {rows.length ? (
        <div className="card overflow-x-auto no-print">
          <table className="w-full min-w-[860px] border-collapse">
            <thead>
              <tr className="border-b border-ink-200">
                <th className="th">Invoice</th>
                <th className="th">Customer</th>
                <th className="th">Issued</th>
                <th className="th">Due</th>
                <th className="th text-right">Total</th>
                <th className="th text-right">Balance</th>
                <th className="th">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {rows.map((inv) => {
                const st = effectiveStatus(inv as never);
                const balance = st === 'CANCELLED' ? 0 : Number(inv.total) - Number(inv.amount_paid);
                return (
                  <tr key={inv.id} className="hover:bg-ink-50/70">
                    <td className="td">
                      <Link href={`/invoices/${inv.id}`} className="font-semibold text-brand-700 hover:underline">
                        {inv.number}
                      </Link>
                      <p className="text-[11px] text-ink-400">{inv.item_count} item{inv.item_count === 1 ? '' : 's'}</p>
                    </td>
                    <td className="td">
                      <p className="font-medium text-ink-800">{inv.customer_name}</p>
                      <p className="text-[11px] text-ink-400">{inv.customer_gstin || 'Unregistered'}</p>
                    </td>
                    <td className="td whitespace-nowrap">{fmtDate(inv.issue_date)}</td>
                    <td className="td whitespace-nowrap">
                      <span className={st === 'OVERDUE' ? 'font-semibold text-rose-600' : ''}>
                        {fmtDate(inv.due_date)}
                      </span>
                    </td>
                    <td className="td text-right font-semibold tabular-nums text-ink-900">{money(inv.total)}</td>
                    <td className="td text-right tabular-nums">
                      <span className={balance > 0 ? 'font-semibold text-ink-800' : 'text-ink-400'}>
                        {money(balance)}
                      </span>
                    </td>
                    <td className="td"><StatusBadge status={st} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState
          icon={<ReceiptText size={40} />}
          title={q || status !== 'ALL' ? 'No invoices match this filter' : 'No invoices yet'}
          body={
            q || status !== 'ALL'
              ? 'Try a different status or clear the search.'
              : 'Create your first GST invoice — tax splits, stock deduction and accounting entries post automatically.'
          }
          action={
            <Link href="/invoices/new" className="btn-primary btn-sm">
              <Plus size={14} /> New invoice
            </Link>
          }
        />
      )}
    </div>
  );
}
