import Link from 'next/link';
import Image from 'next/image';
import { db } from '@/lib/db';
import { getAuth, resolveOrgId } from '@/lib/auth';
import { ensureSeeded } from '@/lib/bootstrap';
import { money, num } from '@/lib/format';
import { PageHeader, EmptyState, Badge, StatusBadge } from '@/components/ui';
import { Package, Plus, Search, Boxes } from 'lucide-react';

export const dynamic = 'force-dynamic';

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  await ensureSeeded();
  const auth = await getAuth();
  if (!auth) return null;
  const orgId = await resolveOrgId(auth, new URL('/products', 'http://internal'));
  if (!orgId) return null;
  const sp = await searchParams;
  const q = (sp.q || '').trim();

  const rows = (
    q
      ? db
          .prepare(
            `SELECT p.*, COALESCE((SELECT SUM(qty) FROM inventory_levels il WHERE il.product_id = p.id), 0) AS stock
             FROM products p WHERE p.org_id = ? AND (p.name LIKE ? OR p.sku LIKE ? OR p.hsn_code LIKE ?)
             ORDER BY p.name`,
          )
          .all(orgId, `%${q}%`, `%${q}%`, `%${q}%`)
      : db
          .prepare(
            `SELECT p.*, COALESCE((SELECT SUM(qty) FROM inventory_levels il WHERE il.product_id = p.id), 0) AS stock
             FROM products p WHERE p.org_id = ? ORDER BY p.name`,
          )
          .all(orgId)
  ) as Array<Record<string, any>>;

  const stockValue = rows.reduce((s, r) => s + Number(r.stock) * Number(r.purchase_price), 0);
  const lowCount = rows.filter((r) => r.reorder_level > 0 && Number(r.stock) <= Number(r.reorder_level)).length;

  return (
    <div>
      <PageHeader
        title="Products"
        subtitle={`${rows.length} SKUs · stock value ${money(stockValue)}${lowCount ? ` · ${lowCount} below reorder level` : ''}`}
        actions={
          <>
            <Link href="/inventory" className="btn-secondary btn-sm">
              <Boxes size={14} /> Inventory
            </Link>
            <Link href="/products/new" className="btn-primary btn-sm">
              <Plus size={14} /> Add product
            </Link>
          </>
        }
      />

      <form className="mb-4 relative w-full max-w-sm no-print" action="/products" method="GET">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
        <input name="q" defaultValue={q} placeholder="Search name, SKU or HSN…" className="input pl-9 py-2" />
      </form>

      {rows.length ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {rows.map((p) => {
            const low = p.reorder_level > 0 && Number(p.stock) <= Number(p.reorder_level);
            return (
              <Link key={p.id} href={`/products/${p.id}`} className="card group overflow-hidden hover:shadow-pop transition-shadow">
                <div className="relative flex h-28 items-center justify-center bg-gradient-to-br from-ink-50 to-brand-50/60">
                  {p.image_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={p.image_url}
                      alt={p.name}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <Package size={34} className="text-ink-300 group-hover:text-brand-400 transition-colors" />
                  )}
                  <div className="absolute right-2 top-2 flex gap-1">
                    {low ? <Badge tone="amber">Low stock</Badge> : null}
                    <StatusBadge status={p.status} />
                  </div>
                </div>
                <div className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-ink-900">{p.name}</p>
                      <p className="font-mono text-[11px] text-ink-400">{p.sku} · HSN {p.hsn_code || '—'}</p>
                    </div>
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
                    <div className="rounded-lg bg-ink-50 py-1.5">
                      <p className="font-bold text-ink-800 tabular-nums">{num(p.stock, 0)}</p>
                      <p className="text-[10px] uppercase text-ink-400">Stock</p>
                    </div>
                    <div className="rounded-lg bg-ink-50 py-1.5">
                      <p className="font-bold text-ink-800 tabular-nums">{money(p.sale_price, false)}</p>
                      <p className="text-[10px] uppercase text-ink-400">Sale ₹</p>
                    </div>
                    <div className="rounded-lg bg-ink-50 py-1.5">
                      <p className="font-bold text-ink-800 tabular-nums">{num(p.gst_rate, 0)}%</p>
                      <p className="text-[10px] uppercase text-ink-400">GST</p>
                    </div>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      ) : (
        <EmptyState
          icon={<Package size={40} />}
          title={q ? 'No products match' : 'No products yet'}
          body="Create products with SKU, HSN, GST rate, pricing and images — they become one-tap lines on invoices and purchases."
          action={
            <Link href="/products/new" className="btn-primary btn-sm">
              <Plus size={14} /> Add product
            </Link>
          }
        />
      )}
    </div>
  );
}
