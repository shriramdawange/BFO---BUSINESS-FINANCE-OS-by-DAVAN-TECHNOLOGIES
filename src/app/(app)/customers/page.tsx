import Link from 'next/link';
import { db } from '@/lib/db';
import { getAuth, resolveOrgId } from '@/lib/auth';
import { ensureSeeded } from '@/lib/bootstrap';
import { money } from '@/lib/format';
import { PageHeader, EmptyState, Badge } from '@/components/ui';
import { Users, Plus, Search } from 'lucide-react';
import PartyForm from '@/components/party-form';

export const dynamic = 'force-dynamic';

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  await ensureSeeded();
  const auth = await getAuth();
  if (!auth) return null;
  const orgId = await resolveOrgId(auth, new URL('/customers', 'http://internal'));
  if (!orgId) return null;
  const sp = await searchParams;
  const q = (sp.q || '').trim();

  const rows = (
    q
      ? db
          .prepare(
            `SELECT c.*,
              (SELECT COALESCE(SUM(total - amount_paid),0) FROM invoices WHERE customer_id = c.id AND status IN ('SENT','PARTIAL')) AS balance,
              (SELECT COUNT(*) FROM invoices WHERE customer_id = c.id) AS invoice_count
             FROM customers c WHERE c.org_id = ? AND (c.name LIKE ? OR c.gstin LIKE ? OR c.phone LIKE ?)
             ORDER BY c.name`,
          )
          .all(orgId, `%${q}%`, `%${q}%`, `%${q}%`)
      : db
          .prepare(
            `SELECT c.*,
              (SELECT COALESCE(SUM(total - amount_paid),0) FROM invoices WHERE customer_id = c.id AND status IN ('SENT','PARTIAL')) AS balance,
              (SELECT COUNT(*) FROM invoices WHERE customer_id = c.id) AS invoice_count
             FROM customers c WHERE c.org_id = ? ORDER BY c.name`,
          )
          .all(orgId)
  ) as Array<Record<string, any>>;

  const totalBalance = rows.reduce((s, r) => s + Number(r.balance), 0);

  return (
    <div>
      <PageHeader
        title="Customers"
        subtitle={`${rows.length} customers · ${money(totalBalance)} outstanding across open invoices`}
        actions={<PartyForm kind="customer" />}
      />

      <form className="mb-4 relative w-full max-w-sm no-print" action="/customers" method="GET">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
        <input name="q" defaultValue={q} placeholder="Search name, GSTIN or phone…" className="input pl-9 py-2" />
      </form>

      {rows.length ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((c) => (
            <Link key={c.id} href={`/customers/${c.id}`} className="card p-4 hover:shadow-pop transition-shadow">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-ink-900">{c.name}</p>
                  <p className="font-mono text-[11px] text-ink-400">{c.gstin || 'Unregistered'}</p>
                </div>
                {Number(c.balance) > 0 ? <Badge tone="amber">Due</Badge> : <Badge tone="green">Settled</Badge>}
              </div>
              <div className="mt-3 flex items-end justify-between text-xs">
                <div className="text-ink-500">
                  <p>{c.state_name} ({c.state_code})</p>
                  <p>{c.invoice_count} invoice{c.invoice_count === 1 ? '' : 's'}</p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] uppercase tracking-wide text-ink-400">Balance</p>
                  <p className={`text-sm font-bold tabular-nums ${Number(c.balance) > 0 ? 'text-amber-600' : 'text-ink-400'}`}>
                    {money(c.balance)}
                  </p>
                </div>
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <EmptyState
          icon={<Users size={40} />}
          title={q ? 'No customers found' : 'No customers yet'}
          body="Add GSTIN and state to auto-apply the right tax treatment on every invoice."
          action={<PartyForm kind="customer" />}
        />
      )}
      <p className="mt-4 text-xs text-ink-400 no-print">
        Looking to add suppliers instead?{' '}
        <Link href="/suppliers" className="font-semibold text-brand-600 hover:underline">Suppliers →</Link>
      </p>
      <div className="hidden"><Plus size={1} /></div>
    </div>
  );
}
