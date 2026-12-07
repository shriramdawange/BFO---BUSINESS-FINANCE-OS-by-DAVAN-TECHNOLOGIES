import { notFound, redirect } from 'next/navigation';
import { db } from '@/lib/db';
import { getAuth, resolveOrgId } from '@/lib/auth';
import { ensureSeeded } from '@/lib/bootstrap';
import { money, num, fmtDate } from '@/lib/format';
import { PageHeader, Card, Badge, StatusBadge } from '@/components/ui';
import ProductForm from '@/components/product-form';
import Link from 'next/link';
import { ArrowLeft, Boxes, TrendingUp, TrendingDown } from 'lucide-react';
import { plain } from '@/lib/plain';

export const dynamic = 'force-dynamic';

export default async function ProductDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await ensureSeeded();
  const auth = await getAuth();
  if (!auth) redirect('/login');
  const orgId = await resolveOrgId(auth, new URL('/products', 'http://internal'));
  if (!orgId) redirect('/dashboard');
  const { id } = await params;

  const product = db.prepare('SELECT * FROM products WHERE id = ? AND org_id = ?').get(id, orgId) as
    | Record<string, any>
    | undefined;
  if (!product) notFound();

  const levels = db
    .prepare(
      `SELECT il.qty, w.name AS warehouse, w.location FROM inventory_levels il
       JOIN warehouses w ON w.id = il.warehouse_id WHERE il.product_id = ?`,
    )
    .all(id) as Array<{ qty: number; warehouse: string; location: string | null }>;
  const totalStock = levels.reduce((s, l) => s + Number(l.qty), 0);

  const moves = db
    .prepare(
      `SELECT s.delta, s.reason, s.note, s.created_at, s.ref_type FROM stock_moves s
       WHERE s.product_id = ? ORDER BY s.created_at DESC, s.rowid DESC LIMIT 15`,
    )
    .all(id) as Array<Record<string, any>>;

  const sales = db
    .prepare(
      `SELECT COUNT(*) c, COALESCE(SUM(ii.line_net),0) revenue FROM invoice_items ii
       JOIN invoices iv ON iv.id = ii.invoice_id
       WHERE ii.product_id = ? AND iv.org_id = ? AND iv.status != 'CANCELLED'`,
    )
    .get(id, orgId) as { c: number; revenue: number };
  const purchases = db
    .prepare(
      `SELECT COUNT(*) c, COALESCE(SUM(pi.line_net),0) cost FROM purchase_items pi
       JOIN purchases pu ON pu.id = pi.purchase_id
       WHERE pi.product_id = ? AND pu.org_id = ? AND pu.status != 'CANCELLED'`,
    )
    .get(id, orgId) as { c: number; cost: number };

  const margin =
    sales.revenue > 0
      ? ((sales.revenue - (purchases.cost || sales.revenue * 0.65)) / sales.revenue) * 100
      : 0;

  return (
    <div className="max-w-4xl">
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            <Link href="/products" className="btn-ghost btn-sm -ml-2" aria-label="Back">
              <ArrowLeft size={15} />
            </Link>
            {product.name}
            <StatusBadge status={product.status} />
          </span>
        }
        subtitle={`${product.sku} · HSN ${product.hsn_code || '—'} · GST ${num(product.gst_rate)}% · ${product.unit}`}
        actions={
          <Link href="/inventory" className="btn-secondary btn-sm">
            <Boxes size={14} /> Adjust stock
          </Link>
        }
      />

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <ProductForm product={plain(product) as never} />
        </div>

        <div className="space-y-5">
          <Card className="p-5">
            <h3 className="text-sm font-bold text-ink-800">Stock by warehouse</h3>
            <p className="mt-1 text-2xl font-black tabular-nums text-ink-900">{num(totalStock)}</p>
            <p className="text-xs text-ink-400">total units · value {money(totalStock * Number(product.purchase_price))}</p>
            <ul className="mt-3 space-y-1.5">
              {levels.map((l) => (
                <li key={l.warehouse} className="flex items-center justify-between rounded-lg bg-ink-50 px-3 py-2 text-xs">
                  <span className="font-medium text-ink-700">{l.warehouse}</span>
                  <span className="font-bold tabular-nums">{num(l.qty)}</span>
                </li>
              ))}
              {!levels.length ? <li className="text-xs text-ink-400">No stock records.</li> : null}
            </ul>
            {product.reorder_level > 0 && totalStock <= product.reorder_level ? (
              <div className="mt-3">
                <Badge tone="amber">At / below reorder level ({num(product.reorder_level)})</Badge>
              </div>
            ) : null}
          </Card>

          <Card className="p-5">
            <h3 className="text-sm font-bold text-ink-800">Performance</h3>
            <div className="mt-3 space-y-2.5 text-sm">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-ink-500"><TrendingUp size={14} className="text-emerald-600" /> Sold on {sales.c} invoices</span>
                <span className="font-bold tabular-nums">{money(sales.revenue)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-ink-500"><TrendingDown size={14} className="text-violet-600" /> Purchased {purchases.c}×</span>
                <span className="font-bold tabular-nums">{money(purchases.cost)}</span>
              </div>
              <div className="flex items-center justify-between border-t border-ink-100 pt-2">
                <span className="text-ink-500">Indicative margin</span>
                <span className={`font-bold ${margin >= 30 ? 'text-emerald-600' : margin >= 10 ? 'text-amber-600' : 'text-rose-600'}`}>
                  {num(margin, 1)}%
                </span>
              </div>
            </div>
          </Card>

          <Card className="p-5">
            <h3 className="text-sm font-bold text-ink-800">Recent stock movements</h3>
            <ul className="mt-3 space-y-1.5">
              {moves.map((m, i) => (
                <li key={i} className="flex items-center justify-between rounded-lg border border-ink-100 px-3 py-2 text-xs">
                  <span>
                    <span className={`font-bold ${m.delta >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                      {m.delta >= 0 ? '+' : ''}{num(m.delta, 0)}
                    </span>{' '}
                    <span className="text-ink-500">{m.reason}</span>
                  </span>
                  <span className="text-ink-400">{fmtDate(m.created_at)}</span>
                </li>
              ))}
              {!moves.length ? <li className="text-xs text-ink-400">No movements yet.</li> : null}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
