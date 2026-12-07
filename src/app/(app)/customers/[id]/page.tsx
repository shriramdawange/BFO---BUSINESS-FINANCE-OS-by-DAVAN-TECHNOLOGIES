import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { db } from '@/lib/db';
import { getAuth, resolveOrgId } from '@/lib/auth';
import { ensureSeeded } from '@/lib/bootstrap';
import { money, fmtDate } from '@/lib/format';
import { effectiveStatus, STATE_CODES } from '@/lib/gst';
import { PageHeader, Card, StatusBadge, Badge } from '@/components/ui';
import PartyForm from '@/components/party-form';
import { ArrowLeft, Mail, Phone, MapPin, ReceiptText } from 'lucide-react';
import { plain } from '@/lib/plain';

export const dynamic = 'force-dynamic';

export default async function CustomerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await ensureSeeded();
  const auth = await getAuth();
  if (!auth) redirect('/login');
  const orgId = await resolveOrgId(auth, new URL('/customers', 'http://internal'));
  if (!orgId) redirect('/dashboard');
  const { id } = await params;

  const c = db.prepare('SELECT * FROM customers WHERE id = ? AND org_id = ?').get(id, orgId) as
    | Record<string, any>
    | undefined;
  if (!c) notFound();

  const invoices = db
    .prepare(
      `SELECT *, (total - amount_paid) AS balance FROM invoices
       WHERE org_id = ? AND customer_id = ? ORDER BY issue_date DESC LIMIT 100`,
    )
    .all(orgId, id) as Array<Record<string, any>>;

  const open = invoices.filter((i) => ['SENT', 'PARTIAL'].includes(i.status));
  const totalBilled = invoices.filter((i) => i.status !== 'CANCELLED').reduce((s, i) => s + Number(i.total), 0);
  const outstanding = open.reduce((s, i) => s + Number(i.balance), 0);
  const overdue = open.filter((i) => i.due_date && i.due_date < new Date().toISOString().slice(0, 10));

  return (
    <div className="max-w-4xl">
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            <Link href="/customers" className="btn-ghost btn-sm -ml-2" aria-label="Back">
              <ArrowLeft size={15} />
            </Link>
            {c.name}
          </span>
        }
        subtitle={`${c.gstin || 'Unregistered'} · ${STATE_CODES[c.state_code] || c.state_name} (${c.state_code})`}
        actions={
          <>
            <PartyForm kind="customer" existing={plain(c) as never} />
            <Link href={`/invoices/new`} className="btn-primary btn-sm">
              <ReceiptText size={14} /> New invoice
            </Link>
          </>
        }
      />

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <div className="grid grid-cols-3 gap-3">
            <Card className="p-4">
              <p className="text-xs font-semibold uppercase text-ink-500">Total billed</p>
              <p className="mt-1 text-xl font-black tabular-nums">{money(totalBilled)}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs font-semibold uppercase text-ink-500">Outstanding</p>
              <p className={`mt-1 text-xl font-black tabular-nums ${outstanding > 0 ? 'text-amber-600' : 'text-ink-400'}`}>
                {money(outstanding)}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-xs font-semibold uppercase text-ink-500">Overdue</p>
              <p className={`mt-1 text-xl font-black tabular-nums ${overdue.length ? 'text-rose-600' : 'text-emerald-600'}`}>
                {overdue.length}
              </p>
            </Card>
          </div>

          <Card className="overflow-x-auto">
            <div className="border-b border-ink-100 px-5 py-3.5">
              <h2 className="text-sm font-bold text-ink-800">Invoices</h2>
            </div>
            {invoices.length ? (
              <table className="w-full min-w-[560px]">
                <thead>
                  <tr className="border-b border-ink-200 bg-ink-50">
                    <th className="th">Invoice</th>
                    <th className="th">Date</th>
                    <th className="th text-right">Total</th>
                    <th className="th text-right">Balance</th>
                    <th className="th">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100">
                  {invoices.map((inv) => {
                    const st = effectiveStatus(inv as never);
                    return (
                      <tr key={inv.id} className="hover:bg-ink-50/70">
                        <td className="td">
                          <Link href={`/invoices/${inv.id}`} className="font-semibold text-brand-700 hover:underline">
                            {inv.number}
                          </Link>
                        </td>
                        <td className="td">{fmtDate(inv.issue_date)}</td>
                        <td className="td text-right font-semibold tabular-nums">{money(inv.total)}</td>
                        <td className="td text-right tabular-nums">{money(st === 'CANCELLED' ? 0 : inv.balance)}</td>
                        <td className="td"><StatusBadge status={st} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <p className="px-5 py-8 text-center text-sm text-ink-400">No invoices yet.</p>
            )}
          </Card>
        </div>

        <div className="space-y-5">
          <Card className="p-5">
            <h3 className="text-sm font-bold text-ink-800">Contact</h3>
            <ul className="mt-3 space-y-2.5 text-sm text-ink-600">
              {c.address ? (
                <li className="flex items-start gap-2"><MapPin size={14} className="mt-0.5 shrink-0 text-ink-400" /> {c.address}</li>
              ) : null}
              {c.email ? (
                <li className="flex items-center gap-2"><Mail size={14} className="shrink-0 text-ink-400" /> {c.email}</li>
              ) : null}
              {c.phone ? (
                <li className="flex items-center gap-2"><Phone size={14} className="shrink-0 text-ink-400" /> {c.phone}</li>
              ) : null}
              <li className="flex items-center justify-between rounded-lg bg-ink-50 px-3 py-2">
                <span className="text-xs text-ink-500">Credit terms</span>
                <Badge tone="indigo">{c.credit_days} days</Badge>
              </li>
            </ul>
          </Card>

          <Card className="p-5">
            <h3 className="text-sm font-bold text-ink-800">Activity</h3>
            <ul className="mt-3 space-y-2 text-xs">
              <li className="flex justify-between"><span className="text-ink-500">Invoices</span><span className="font-bold">{invoices.length}</span></li>
              <li className="flex justify-between"><span className="text-ink-500">Open invoices</span><span className="font-bold">{open.length}</span></li>
              <li className="flex justify-between"><span className="text-ink-500">Overdue</span><span className={`font-bold ${overdue.length ? 'text-rose-600' : ''}`}>{overdue.length}</span></li>
              <li className="flex justify-between"><span className="text-ink-500">Customer since</span><span className="font-bold">{fmtDate(c.created_at)}</span></li>
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
