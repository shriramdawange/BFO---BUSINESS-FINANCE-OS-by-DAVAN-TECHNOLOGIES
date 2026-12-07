import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { db } from '@/lib/db';
import { getAuth, resolveOrgId } from '@/lib/auth';
import { ensureSeeded } from '@/lib/bootstrap';
import { money, fmtDate } from '@/lib/format';
import { STATE_CODES } from '@/lib/gst';
import { PageHeader, Card, StatusBadge, Badge } from '@/components/ui';
import PartyForm from '@/components/party-form';
import { ArrowLeft, ScanLine, ShoppingCart } from 'lucide-react';
import { plain } from '@/lib/plain';

export const dynamic = 'force-dynamic';

export default async function SupplierDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await ensureSeeded();
  const auth = await getAuth();
  if (!auth) redirect('/login');
  const orgId = await resolveOrgId(auth, new URL('/suppliers', 'http://internal'));
  if (!orgId) redirect('/dashboard');
  const { id } = await params;

  const s = db.prepare('SELECT * FROM suppliers WHERE id = ? AND org_id = ?').get(id, orgId) as
    | Record<string, any>
    | undefined;
  if (!s) notFound();

  const purchases = db
    .prepare(
      `SELECT *, (total - amount_paid) AS balance FROM purchases
       WHERE org_id = ? AND supplier_id = ? ORDER BY invoice_date DESC LIMIT 100`,
    )
    .all(orgId, id) as Array<Record<string, any>>;

  const total = purchases.filter((p) => p.status !== 'CANCELLED').reduce((a, p) => a + Number(p.total), 0);
  const itc = purchases.filter((p) => p.status !== 'CANCELLED').reduce((a, p) => a + Number(p.tax_total), 0);
  const payable = purchases.filter((p) => p.status === 'RECEIVED').reduce((a, p) => a + Number(p.balance), 0);

  return (
    <div className="max-w-4xl">
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            <Link href="/suppliers" className="btn-ghost btn-sm -ml-2" aria-label="Back">
              <ArrowLeft size={15} />
            </Link>
            {s.name}
          </span>
        }
        subtitle={`${s.gstin || 'No GSTIN'} · ${STATE_CODES[s.state_code] || s.state_name} (${s.state_code}) · credit ${s.credit_days} days`}
        actions={
          <>
            <PartyForm kind="supplier" existing={plain(s) as never} />
            <Link href="/purchases/ocr" className="btn-secondary btn-sm">
              <ScanLine size={14} /> Capture bill
            </Link>
            <Link href="/purchases/new" className="btn-primary btn-sm">
              <ShoppingCart size={14} /> Record purchase
            </Link>
          </>
        }
      />

      <div className="grid grid-cols-3 gap-3">
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase text-ink-500">Total purchased</p>
          <p className="mt-1 text-xl font-black tabular-nums">{money(total)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase text-ink-500">ITC claimed</p>
          <p className="mt-1 text-xl font-black tabular-nums text-emerald-600">{money(itc)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase text-ink-500">Payable</p>
          <p className={`mt-1 text-xl font-black tabular-nums ${payable > 0 ? 'text-amber-600' : 'text-ink-400'}`}>
            {money(payable)}
          </p>
        </Card>
      </div>

      <Card className="mt-5 overflow-x-auto">
        <div className="border-b border-ink-100 px-5 py-3.5">
          <h2 className="text-sm font-bold text-ink-800">Purchase bills</h2>
        </div>
        {purchases.length ? (
          <table className="w-full min-w-[640px]">
            <thead>
              <tr className="border-b border-ink-200 bg-ink-50">
                <th className="th">Bill</th>
                <th className="th">Date</th>
                <th className="th">Source</th>
                <th className="th text-right">Total</th>
                <th className="th text-right">GST credit</th>
                <th className="th">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {purchases.map((p) => (
                <tr key={p.id} className="hover:bg-ink-50/70">
                  <td className="td font-semibold text-ink-800">{p.number}</td>
                  <td className="td">{fmtDate(p.invoice_date)}</td>
                  <td className="td">
                    {p.source === 'OCR' ? <Badge tone="violet">OCR</Badge> : <Badge>Manual</Badge>}
                  </td>
                  <td className="td text-right font-semibold tabular-nums">{money(p.total)}</td>
                  <td className="td text-right tabular-nums text-emerald-700">{money(p.tax_total)}</td>
                  <td className="td"><StatusBadge status={p.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="px-5 py-8 text-center text-sm text-ink-400">No purchases from this supplier yet.</p>
        )}
      </Card>
    </div>
  );
}
