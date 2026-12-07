import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { db } from '@/lib/db';
import { getAuth, resolveOrgId } from '@/lib/auth';
import { ensureSeeded } from '@/lib/bootstrap';
import { money, fmtDate, num } from '@/lib/format';
import { effectiveStatus, STATE_CODES } from '@/lib/gst';
import { PageHeader, Card, StatusBadge, Badge } from '@/components/ui';
import { InvoiceActions } from '@/components/invoice-actions';
import { ArrowLeft, ReceiptText, CheckCircle2 } from 'lucide-react';

export const dynamic = 'force-dynamic';

export default async function InvoiceDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await ensureSeeded();
  const auth = await getAuth();
  if (!auth) redirect('/login');
  const orgId = await resolveOrgId(auth, new URL('/invoices', 'http://internal'));
  if (!orgId) redirect('/dashboard');
  const { id } = await params;

  const inv = db.prepare('SELECT * FROM invoices WHERE id = ? AND org_id = ?').get(id, orgId) as
    | Record<string, any>
    | undefined;
  if (!inv) notFound();

  const items = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY sort').all(id) as Array<
    Record<string, any>
  >;
  const payments = db
    .prepare('SELECT * FROM payments WHERE invoice_id = ? ORDER BY paid_date, rowid')
    .all(id) as Array<Record<string, any>>;
  const org = db.prepare('SELECT * FROM organizations WHERE id = ?').get(orgId) as Record<string, any>;
  const st = effectiveStatus(inv as never);
  const outstanding = Math.max(0, Number(inv.total) - Number(inv.amount_paid));
  const interState = inv.pos_state_code && inv.pos_state_code !== org.state_code;

  return (
    <div className="max-w-4xl">
      <div className="no-print">
        <PageHeader
          title={
            <span className="flex items-center gap-3">
              <Link href="/invoices" className="btn-ghost btn-sm -ml-2" aria-label="Back">
                <ArrowLeft size={15} />
              </Link>
              {inv.number}
              <StatusBadge status={st} />
            </span>
          }
          subtitle={`${inv.customer_name} · issued ${fmtDate(inv.issue_date)} · due ${fmtDate(inv.due_date)}`}
          actions={
            <InvoiceActions invoiceId={inv.id} status={st} outstanding={outstanding} />
          }
        />
      </div>

      {/* Tax invoice (printable) */}
      <Card className="print-area overflow-hidden">
        <div className="border-b border-ink-200 bg-gradient-to-r from-brand-600 to-violet-600 px-6 py-4 text-white">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-lg font-black leading-tight">{org.name}</p>
              <p className="text-xs text-brand-100">{org.legal_name || org.name}</p>
            </div>
            <div className="text-right">
              <p className="text-xs uppercase tracking-widest text-brand-200">Tax Invoice</p>
              <p className="text-xl font-black">{inv.number}</p>
            </div>
          </div>
        </div>

        <div className="grid gap-5 border-b border-ink-100 px-6 py-5 sm:grid-cols-2">
          <div>
            <p className="label">From</p>
            <p className="text-sm font-semibold text-ink-900">{org.name}</p>
            <p className="mt-0.5 whitespace-pre-line text-xs leading-relaxed text-ink-500">
              {org.address}
            </p>
            <p className="mt-1.5 text-xs text-ink-600">
              GSTIN: <span className="font-mono font-semibold">{org.gstin || '—'}</span>
            </p>
            <p className="text-xs text-ink-600">PAN: <span className="font-mono">{org.pan || '—'}</span></p>
          </div>
          <div className="sm:text-right">
            <p className="label">Bill to</p>
            <p className="text-sm font-semibold text-ink-900">{inv.customer_name}</p>
            <p className="mt-0.5 text-xs text-ink-500">
              {STATE_CODES[inv.pos_state_code] || inv.pos_state_name}
              {inv.pos_state_code ? ` (${inv.pos_state_code})` : ''}
            </p>
            <p className="mt-1.5 text-xs text-ink-600">
              GSTIN: <span className="font-mono font-semibold">{inv.customer_gstin || 'Unregistered (B2C)'}</span>
            </p>
            <p className="mt-1 text-xs text-ink-500">
              Issue: <strong>{fmtDate(inv.issue_date)}</strong> · Due: <strong>{fmtDate(inv.due_date)}</strong>
            </p>
            <p className="mt-1 text-xs text-ink-500">
              Place of supply: <strong>{inv.pos_state_name} ({inv.pos_state_code})</strong>
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px]">
            <thead>
              <tr className="border-b border-ink-200 bg-ink-50">
                <th className="th">#</th>
                <th className="th">Description</th>
                <th className="th">HSN</th>
                <th className="th text-right">Qty</th>
                <th className="th text-right">Rate</th>
                <th className="th text-right">Disc</th>
                <th className="th text-right">GST</th>
                <th className="th text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {items.map((it, i) => (
                <tr key={it.id}>
                  <td className="td text-ink-400">{i + 1}</td>
                  <td className="td font-medium text-ink-800">{it.description}</td>
                  <td className="td font-mono text-xs">{it.hsn_code || '—'}</td>
                  <td className="td text-right tabular-nums">{num(it.qty)}</td>
                  <td className="td text-right tabular-nums">{money(it.unit_price)}</td>
                  <td className="td text-right tabular-nums">
                    {it.discount_pct ? `${num(it.discount_pct)}%` : '—'}
                  </td>
                  <td className="td text-right tabular-nums">{num(it.gst_rate)}%</td>
                  <td className="td text-right font-semibold tabular-nums">{money(it.line_total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="grid gap-6 border-t border-ink-200 px-6 py-5 sm:grid-cols-2">
          <div className="space-y-3">
            <div className="rounded-lg bg-ink-50 p-3.5">
              <p className="label mb-2">Tax summary</p>
              <div className="space-y-1.5 text-xs">
                {(() => {
                  const taxable = Number(inv.subtotal);
                  const tax = Number(inv.tax_total);
                  if (interState) {
                    return (
                      <>
                        <Row k="Taxable value" v={money(taxable)} />
                        <Row k="IGST" v={money(tax)} />
                      </>
                    );
                  }
                  return (
                    <>
                      <Row k="Taxable value" v={money(taxable)} />
                      <Row k={`CGST`} v={money(tax / 2)} />
                      <Row k={`SGST`} v={money(tax - tax / 2)} />
                    </>
                  );
                })()}
                {Number(inv.discount_total) > 0 ? (
                  <Row k="Discount" v={`−${money(inv.discount_total)}`} />
                ) : null}
                {Number(inv.round_off) !== 0 ? <Row k="Round off" v={money(inv.round_off)} /> : null}
              </div>
            </div>
            {org.bank_name ? (
              <div className="rounded-lg border border-ink-200 p-3.5 text-xs text-ink-600">
                <p className="label mb-1.5">Bank details</p>
                <p><strong>{org.bank_name}</strong> · A/C {org.bank_account} · IFSC {org.bank_ifsc}</p>
              </div>
            ) : null}
          </div>

          <div>
            <div className="space-y-2 rounded-lg bg-ink-50 p-4 text-sm">
              <Row k="Taxable value" v={money(inv.subtotal)} />
              <Row k="Taxes" v={money(inv.tax_total)} />
              <Row k="Round off" v={money(inv.round_off)} />
              <div className="border-t border-ink-200 pt-2 flex justify-between text-base font-black text-ink-900">
                <span>Total</span>
                <span className="tabular-nums">{money(inv.total)}</span>
              </div>
              <Row k="Paid" v={money(inv.amount_paid)} muted />
              <div className="flex justify-between font-bold text-brand-700">
                <span>Balance due</span>
                <span className="tabular-nums">{money(outstanding)}</span>
              </div>
            </div>

            {payments.length ? (
              <div className="mt-4">
                <p className="label">Payments received</p>
                <ul className="space-y-1.5">
                  {payments.map((p) => (
                    <li key={p.id} className="flex items-center justify-between rounded-lg border border-ink-200 px-3 py-2 text-xs">
                      <span className="flex items-center gap-1.5 text-emerald-600">
                        <CheckCircle2 size={13} /> {money(p.amount)}
                      </span>
                      <span className="text-ink-500">{p.mode}{p.ref_no ? ` · ${p.ref_no}` : ''}</span>
                      <span className="font-medium text-ink-700">{fmtDate(p.paid_date)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {inv.notes ? (
              <p className="mt-4 rounded-lg border border-dashed border-ink-200 p-3 text-xs italic text-ink-500">
                “{inv.notes}”
              </p>
            ) : null}
          </div>
        </div>

        <div className="border-t border-ink-100 px-6 py-4 text-center text-[11px] text-ink-400">
          This is a computer-generated tax invoice from Business Finance OS · {org.name} ·{' '}
          {inv.reverse_charge ? 'Reverse charge applicable' : `Tax payable under ${interState ? 'IGST' : 'CGST/SGST'}`}
        </div>
      </Card>

      <div className="mt-4 flex flex-wrap gap-2 no-print">
        <Badge tone={st === 'PAID' ? 'green' : st === 'OVERDUE' ? 'red' : 'indigo'}>
          {st}
        </Badge>
        {inv.status === 'DRAFT' ? (
          <span className="text-xs text-ink-500">
            Draft — send it to post to the books and reduce stock.
          </span>
        ) : (
          <span className="text-xs text-ink-500">
            Posted to accounting journal · <ReceiptText size={11} className="inline" /> stock adjusted
          </span>
        )}
      </div>
    </div>
  );
}

function Row({ k, v, muted = false }: { k: string; v: string; muted?: boolean }) {
  return (
    <div className={`flex justify-between ${muted ? 'text-ink-400' : 'text-ink-600'}`}>
      <span>{k}</span>
      <span className="font-semibold tabular-nums text-ink-800">{v}</span>
    </div>
  );
}
