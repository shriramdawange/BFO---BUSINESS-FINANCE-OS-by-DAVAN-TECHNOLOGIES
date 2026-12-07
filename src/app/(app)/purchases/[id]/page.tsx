import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { db } from '@/lib/db';
import { getAuth, resolveOrgId } from '@/lib/auth';
import { ensureSeeded } from '@/lib/bootstrap';
import { money, fmtDate, num } from '@/lib/format';
import { PageHeader, Card, StatusBadge, Badge } from '@/components/ui';
import { PurchaseActions } from '@/components/purchase-actions';
import { ArrowLeft, ShoppingCart, BookOpenCheck } from 'lucide-react';

export const dynamic = 'force-dynamic';

export default async function PurchaseDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await ensureSeeded();
  const auth = await getAuth();
  if (!auth) redirect('/login');
  const orgId = await resolveOrgId(auth, new URL('/purchases', 'http://internal'));
  if (!orgId) redirect('/dashboard');
  const { id } = await params;

  const pur = db.prepare('SELECT * FROM purchases WHERE id = ? AND org_id = ?').get(id, orgId) as
    | Record<string, any>
    | undefined;
  if (!pur) notFound();

  const items = db.prepare('SELECT * FROM purchase_items WHERE purchase_id = ? ORDER BY sort').all(id) as Array<
    Record<string, any>
  >;
  const supplier = pur.supplier_id
    ? (db.prepare('SELECT * FROM suppliers WHERE id = ? AND org_id = ?').get(pur.supplier_id, orgId) as
        | Record<string, any>
        | undefined)
    : undefined;
  const entry = db
    .prepare("SELECT * FROM journal_entries WHERE org_id = ? AND ref_type = 'PURCHASE' AND ref_id = ? ORDER BY created_at DESC LIMIT 1")
    .get(orgId, id) as Record<string, any> | undefined;
  const lines = entry
    ? (db
        .prepare(
          `SELECT jl.*, a.code, a.name FROM journal_lines jl JOIN accounts a ON a.id = jl.account_id
           WHERE jl.entry_id = ? ORDER BY a.code`,
        )
        .all(entry.id) as Array<Record<string, any>>)
    : [];

  return (
    <div className="max-w-4xl">
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            <Link href="/purchases" className="btn-ghost btn-sm -ml-2" aria-label="Back">
              <ArrowLeft size={15} />
            </Link>
            {pur.number}
          </span>
        }
        subtitle={supplier ? `Supplier bill from ${supplier.name}` : 'Supplier bill'}
        actions={<PurchaseActions purchaseId={pur.id} status={pur.status} />}
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="sm:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-black uppercase tracking-wide text-ink-500">Items</h2>
            <StatusBadge status={pur.status} />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-ink-200 text-left text-[11px] uppercase tracking-wide text-ink-400">
                  <th className="th">Description</th>
                  <th className="th">HSN</th>
                  <th className="th text-right">Qty</th>
                  <th className="th text-right">Rate</th>
                  <th className="th text-right">GST</th>
                  <th className="th text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {items.map((it) => (
                  <tr key={it.id}>
                    <td className="td font-medium text-ink-800">{it.description}</td>
                    <td className="td font-mono text-[11px] text-ink-500">{it.hsn_code || '—'}</td>
                    <td className="td text-right tabular-nums">{num(it.qty)}</td>
                    <td className="td text-right tabular-nums">{money(it.unit_price)}</td>
                    <td className="td text-right tabular-nums">{it.gst_rate}%</td>
                    <td className="td text-right font-semibold tabular-nums">{money(it.line_total)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={5} className="td text-right text-ink-500">Taxable value</td>
                  <td className="td text-right tabular-nums">{money(pur.subtotal)}</td>
                </tr>
                <tr>
                  <td colSpan={5} className="td text-right text-ink-500">GST</td>
                  <td className="td text-right tabular-nums">{money(pur.tax_total)}</td>
                </tr>
                {Number(pur.round_off) !== 0 && (
                  <tr>
                    <td colSpan={5} className="td text-right text-ink-500">Round off</td>
                    <td className="td text-right tabular-nums">{money(pur.round_off)}</td>
                  </tr>
                )}
                <tr className="border-t-2 border-ink-300">
                  <td colSpan={5} className="td text-right font-black">Total</td>
                  <td className="td text-right font-black tabular-nums">{money(pur.total)}</td>
                </tr>
                <tr>
                  <td colSpan={5} className="td text-right text-ink-500">Paid</td>
                  <td className="td text-right tabular-nums text-emerald-700">{money(pur.amount_paid)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </Card>

        <div className="space-y-4">
          <Card>
            <h3 className="mb-2 flex items-center gap-2 text-sm font-black uppercase tracking-wide text-ink-500">
              <ShoppingCart size={14} /> Supplier
            </h3>
            {supplier ? (
              <div className="space-y-1 text-sm">
                <p className="font-semibold text-ink-800">{supplier.name}</p>
                <p className="font-mono text-xs text-ink-500">{supplier.gstin || 'No GSTIN'}</p>
                <p className="text-xs text-ink-500">{supplier.address || ''}</p>
                {supplier.phone ? <p className="text-xs text-ink-500">{supplier.phone}</p> : null}
              </div>
            ) : (
              <p className="text-sm text-ink-500">—</p>
            )}
            <div className="mt-3 space-y-1 border-t border-ink-100 pt-3 text-xs text-ink-500">
              <p>Bill date: <span className="font-medium text-ink-700">{fmtDate(pur.invoice_date)}</span></p>
              {pur.due_date ? <p>Due: <span className="font-medium text-ink-700">{fmtDate(pur.due_date)}</span></p> : null}
              <p>Source: <Badge>{pur.source === 'OCR' ? `OCR ${Math.round((pur.ocr_confidence || 0) * 100)}%` : 'Manual'}</Badge></p>
            </div>
          </Card>

          <Card>
            <h3 className="mb-2 flex items-center gap-2 text-sm font-black uppercase tracking-wide text-ink-500">
              <BookOpenCheck size={14} /> Accounting entry
            </h3>
            {lines.length ? (
              <table className="w-full text-sm">
                <tbody className="divide-y divide-ink-100">
                  {lines.map((l) => (
                    <tr key={l.id}>
                      <td className="py-1.5 pr-2">
                        <p className="text-xs font-medium text-ink-700">{l.code} {l.name}</p>
                      </td>
                      <td className="py-1.5 text-right tabular-nums text-xs">
                        {Number(l.debit) > 0 ? <span>Dr {money(l.debit)}</span> : <span className="text-ink-500">Cr {money(l.credit)}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-xs text-ink-500">No journal entry (purchase cancelled or deleted).</p>
            )}
            {entry ? <p className="mt-2 text-[11px] text-ink-400">Posted {fmtDate(entry.entry_date)} · {entry.memo}</p> : null}
          </Card>

          {pur.notes ? (
            <Card>
              <h3 className="mb-2 text-sm font-black uppercase tracking-wide text-ink-500">Notes</h3>
              <p className="whitespace-pre-wrap text-sm text-ink-600">{pur.notes}</p>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
