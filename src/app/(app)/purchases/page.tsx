import Link from 'next/link';
import { db } from '@/lib/db';
import { getAuth, resolveOrgId } from '@/lib/auth';
import { ensureSeeded } from '@/lib/bootstrap';
import { money, fmtDate } from '@/lib/format';
import { PageHeader, StatusBadge, EmptyState, Badge } from '@/components/ui';
import { ShoppingCart, Plus, ScanLine, Search } from 'lucide-react';

export const dynamic = 'force-dynamic';

export default async function PurchasesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; source?: string }>;
}) {
  await ensureSeeded();
  const auth = await getAuth();
  if (!auth) return null;
  const orgId = await resolveOrgId(auth, new URL('/purchases', 'http://internal'));
  if (!orgId) return null;
  const sp = await searchParams;
  const q = (sp.q || '').trim();
  const source = sp.source || '';

  let sql = `SELECT p.*, (SELECT COUNT(*) FROM purchase_items WHERE purchase_id = p.id) AS item_count
             FROM purchases p WHERE p.org_id = ?`;
  const args: any[] = [orgId];
  if (q) {
    sql += ' AND (p.number LIKE ? OR p.supplier_name LIKE ?)';
    args.push(`%${q}%`, `%${q}%`);
  }
  if (source) {
    sql += ' AND p.source = ?';
    args.push(source);
  }
  sql += ' ORDER BY p.invoice_date DESC, p.rowid DESC LIMIT 300';
  const rows = db.prepare(sql).all(...args) as Array<Record<string, any>>;

  const totals = rows.reduce(
    (acc, r) => ({
      count: acc.count + 1,
      amount: acc.amount + Number(r.total),
      open: acc.open + (r.status === 'RECEIVED' ? Number(r.total) - Number(r.amount_paid) : 0),
      tax: acc.tax + Number(r.tax_total),
    }),
    { count: 0, amount: 0, open: 0, tax: 0 },
  );

  return (
    <div>
      <PageHeader
        title="Purchases"
        subtitle={`${totals.count} purchase bills · ${money(totals.amount)} · ${money(totals.tax)} input tax credit · ${money(totals.open)} payable`}
        actions={
          <>
            <Link href="/purchases/ocr" className="btn-secondary btn-sm">
              <ScanLine size={14} /> AI OCR capture
            </Link>
            <Link href="/purchases/new" className="btn-primary btn-sm">
              <Plus size={14} /> Record purchase
            </Link>
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-3 no-print">
        <div className="flex gap-1.5">
          {[
            ['', 'All'],
            ['MANUAL', 'Manual'],
            ['OCR', 'OCR captured'],
          ].map(([v, label]) => (
            <Link
              key={label}
              href={v ? `/purchases?source=${v}` : '/purchases'}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                source === v ? 'bg-brand-600 text-white' : 'border border-ink-200 bg-white text-ink-600'
              }`}
            >
              {label}
            </Link>
          ))}
        </div>
        <form className="ml-auto relative" action="/purchases" method="GET">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
          <input name="q" defaultValue={q} placeholder="Search supplier or number…" className="input w-56 pl-9 py-2" />
        </form>
      </div>

      {rows.length ? (
        <div className="card overflow-x-auto no-print">
          <table className="w-full min-w-[880px]">
            <thead>
              <tr className="border-b border-ink-200">
                <th className="th">Purchase bill</th>
                <th className="th">Supplier</th>
                <th className="th">Date</th>
                <th className="th text-right">Taxable</th>
                <th className="th text-right">GST credit</th>
                <th className="th text-right">Total</th>
                <th className="th">Source</th>
                <th className="th">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {rows.map((p) => (
                <tr key={p.id} className="hover:bg-ink-50/70">
                  <td className="td">
                    <Link href={`/purchases/${p.id}`} className="font-semibold text-ink-800 hover:text-brand-700 hover:underline">{p.number}</Link>
                    <p className="text-[11px] text-ink-400">{p.item_count} item{p.item_count === 1 ? '' : 's'}</p>
                  </td>
                  <td className="td">
                    <p className="font-medium text-ink-800">{p.supplier_name}</p>
                    <p className="font-mono text-[11px] text-ink-400">{p.supplier_gstin || '—'}</p>
                  </td>
                  <td className="td whitespace-nowrap">{fmtDate(p.invoice_date)}</td>
                  <td className="td text-right tabular-nums">{money(p.subtotal)}</td>
                  <td className="td text-right tabular-nums text-emerald-700">{money(p.tax_total)}</td>
                  <td className="td text-right font-semibold tabular-nums text-ink-900">{money(p.total)}</td>
                  <td className="td">
                    {p.source === 'OCR' ? (
                      <Badge tone="violet">
                        <ScanLine size={10} /> OCR {p.ocr_confidence ? `${Math.round(p.ocr_confidence * 100)}%` : ''}
                      </Badge>
                    ) : (
                      <Badge>Manual</Badge>
                    )}
                  </td>
                  <td className="td"><StatusBadge status={p.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState
          icon={<ShoppingCart size={40} />}
          title="No purchases yet"
          body="Record supplier bills manually, or capture them instantly with AI OCR — line items, GSTIN and tax extracted for review."
          action={
            <div className="flex gap-2">
              <Link href="/purchases/new" className="btn-primary btn-sm">Record purchase</Link>
              <Link href="/purchases/ocr" className="btn-secondary btn-sm">Try OCR</Link>
            </div>
          }
        />
      )}
    </div>
  );
}
