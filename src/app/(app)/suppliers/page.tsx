import Link from 'next/link';
import { db } from '@/lib/db';
import { getAuth, resolveOrgId } from '@/lib/auth';
import { ensureSeeded } from '@/lib/bootstrap';
import { money } from '@/lib/format';
import { PageHeader, EmptyState, Badge } from '@/components/ui';
import PartyForm from '@/components/party-form';
import { Truck, Search } from 'lucide-react';

export const dynamic = 'force-dynamic';

export default async function SuppliersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  await ensureSeeded();
  const auth = await getAuth();
  if (!auth) return null;
  const orgId = await resolveOrgId(auth, new URL('/suppliers', 'http://internal'));
  if (!orgId) return null;
  const sp = await searchParams;
  const q = (sp.q || '').trim();

  const rows = (
    q
      ? db
          .prepare(
            `SELECT s.*,
              (SELECT COALESCE(SUM(total - amount_paid),0) FROM purchases WHERE supplier_id = s.id AND status = 'RECEIVED') AS balance,
              (SELECT COUNT(*) FROM purchases WHERE supplier_id = s.id) AS purchase_count,
              (SELECT COALESCE(SUM(tax_total),0) FROM purchases WHERE supplier_id = s.id AND status != 'CANCELLED') AS itc
             FROM suppliers s WHERE s.org_id = ? AND (s.name LIKE ? OR s.gstin LIKE ?)
             ORDER BY s.name`,
          )
          .all(orgId, `%${q}%`, `%${q}%`)
      : db
          .prepare(
            `SELECT s.*,
              (SELECT COALESCE(SUM(total - amount_paid),0) FROM purchases WHERE supplier_id = s.id AND status = 'RECEIVED') AS balance,
              (SELECT COUNT(*) FROM purchases WHERE supplier_id = s.id) AS purchase_count,
              (SELECT COALESCE(SUM(tax_total),0) FROM purchases WHERE supplier_id = s.id AND status != 'CANCELLED') AS itc
             FROM suppliers s WHERE s.org_id = ? ORDER BY s.name`,
          )
          .all(orgId)
  ) as Array<Record<string, any>>;

  return (
    <div>
      <PageHeader
        title="Suppliers"
        subtitle={`${rows.length} suppliers · input tax credit tracked per supplier`}
        actions={<PartyForm kind="supplier" />}
      />

      <form className="mb-4 relative w-full max-w-sm no-print" action="/suppliers" method="GET">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
        <input name="q" defaultValue={q} placeholder="Search name or GSTIN…" className="input pl-9 py-2" />
      </form>

      {rows.length ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((s) => (
            <Link key={s.id} href={`/suppliers/${s.id}`} className="card p-4 hover:shadow-pop transition-shadow">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-ink-900">{s.name}</p>
                  <p className="font-mono text-[11px] text-ink-400">{s.gstin || 'No GSTIN'}</p>
                </div>
                {Number(s.balance) > 0 ? <Badge tone="amber">Payable</Badge> : <Badge tone="green">Paid up</Badge>}
              </div>
              <div className="mt-3 flex items-end justify-between text-xs">
                <div className="text-ink-500">
                  <p>{s.state_name} ({s.state_code})</p>
                  <p>{s.purchase_count} bills · ITC {money(s.itc)}</p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] uppercase tracking-wide text-ink-400">Due</p>
                  <p className={`text-sm font-bold tabular-nums ${Number(s.balance) > 0 ? 'text-amber-600' : 'text-ink-400'}`}>
                    {money(s.balance)}
                  </p>
                </div>
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <EmptyState
          icon={<Truck size={40} />}
          title={q ? 'No suppliers found' : 'No suppliers yet'}
          body="Supplier GSTINs drive input tax credit claims and ITC reconciliation against GSTR-2B."
          action={<PartyForm kind="supplier" />}
        />
      )}
    </div>
  );
}
