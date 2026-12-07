import { db } from '@/lib/db';
import { getAuth, resolveOrgId } from '@/lib/auth';
import { ensureSeeded } from '@/lib/bootstrap';
import { money, num, fmtDate } from '@/lib/format';
import { PageHeader, Card, Badge, EmptyState } from '@/components/ui';
import InventoryAdjuster from '@/components/inventory-adjuster';
import { Boxes, AlertTriangle } from 'lucide-react';
import { plain } from '@/lib/plain';

export const dynamic = 'force-dynamic';

export default async function InventoryPage() {
  await ensureSeeded();
  const auth = await getAuth();
  if (!auth) return null;
  const orgId = await resolveOrgId(auth, new URL('/inventory', 'http://internal'));
  if (!orgId) return null;

  const levels = db
    .prepare(
      `SELECT p.id, p.sku, p.name, p.unit, p.reorder_level, p.purchase_price, p.sale_price, p.status,
              COALESCE(SUM(il.qty), 0) AS stock,
              COALESCE(SUM(il.qty * p.purchase_price), 0) AS stock_value
       FROM products p
       LEFT JOIN inventory_levels il ON il.product_id = p.id
       WHERE p.org_id = ?
       GROUP BY p.id
       ORDER BY (CASE WHEN p.reorder_level > 0 AND COALESCE(SUM(il.qty),0) <= p.reorder_level THEN 0 ELSE 1 END), p.name`,
    )
    .all(orgId) as Array<Record<string, any>>;

  const perWarehouse = db
    .prepare(
      `SELECT w.name AS warehouse, COUNT(DISTINCT il.product_id) AS skus, COALESCE(SUM(il.qty),0) AS units,
              COALESCE(SUM(il.qty * p.purchase_price),0) AS value
       FROM warehouses w
       LEFT JOIN inventory_levels il ON il.warehouse_id = w.id
       LEFT JOIN products p ON p.id = il.product_id
       WHERE w.org_id = ?
       GROUP BY w.id ORDER BY w.is_default DESC`,
    )
    .all(orgId) as Array<Record<string, any>>;

  const moves = db
    .prepare(
      `SELECT s.*, p.sku, p.name AS product_name, w.name AS warehouse, u.name AS actor
       FROM stock_moves s
       JOIN products p ON p.id = s.product_id
       LEFT JOIN warehouses w ON w.id = s.warehouse_id
       LEFT JOIN users u ON u.id = s.created_by
       WHERE s.org_id = ? ORDER BY s.created_at DESC, s.rowid DESC LIMIT 40`,
    )
    .all(orgId) as Array<Record<string, any>>;

  const totalValue = levels.reduce((s, r) => s + Number(r.stock_value), 0);
  const lowLevels = levels.filter((r) => r.reorder_level > 0 && Number(r.stock) <= Number(r.reorder_level));

  return (
    <div>
      <PageHeader
        title="Inventory"
        subtitle={`${levels.length} SKUs · ${money(totalValue)} at cost · ${lowLevels.length} need reordering`}
        actions={<InventoryAdjuster levels={plain(levels) as never} warehouses={plain(perWarehouse) as never} />}
      />

      {lowLevels.length ? (
        <Card className="mb-5 border-amber-200 bg-amber-50/70 p-4">
          <p className="flex items-center gap-1.5 text-sm font-bold text-amber-800">
            <AlertTriangle size={15} /> Reorder soon
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {lowLevels.map((p) => (
              <span key={p.id} className="rounded-lg border border-amber-200 bg-white px-2.5 py-1 text-xs text-amber-900">
                <strong>{p.name}</strong> ({p.sku}) — {num(p.stock)} / {num(p.reorder_level)}
              </span>
            ))}
          </div>
        </Card>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="overflow-x-auto lg:col-span-2">
          <table className="w-full min-w-[640px]">
            <thead>
              <tr className="border-b border-ink-200">
                <th className="th">Product</th>
                <th className="th text-right">Stock</th>
                <th className="th text-right">Reorder at</th>
                <th className="th text-right">Value (cost)</th>
                <th className="th">Health</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {levels.map((p) => {
                const low = p.reorder_level > 0 && Number(p.stock) <= Number(p.reorder_level);
                const out = Number(p.stock) <= 0;
                return (
                  <tr key={p.id} className="hover:bg-ink-50/70">
                    <td className="td">
                      <p className="font-medium text-ink-800">{p.name}</p>
                      <p className="font-mono text-[11px] text-ink-400">{p.sku}</p>
                    </td>
                    <td className="td text-right font-bold tabular-nums">{num(p.stock)}</td>
                    <td className="td text-right tabular-nums text-ink-500">{p.reorder_level ? num(p.reorder_level) : '—'}</td>
                    <td className="td text-right tabular-nums">{money(p.stock_value)}</td>
                    <td className="td">
                      {out ? <Badge tone="red">Out of stock</Badge> : low ? <Badge tone="amber">Low</Badge> : <Badge tone="green">Healthy</Badge>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!levels.length ? (
            <EmptyState icon={<Boxes size={36} />} title="No products" body="Add products to start tracking stock." />
          ) : null}
        </Card>

        <div className="space-y-5">
          <Card className="p-5">
            <h3 className="text-sm font-bold text-ink-800">Warehouses</h3>
            <ul className="mt-3 space-y-2">
              {perWarehouse.map((w) => (
                <li key={w.warehouse} className="rounded-lg border border-ink-200 px-3.5 py-2.5">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-semibold text-ink-800">{w.warehouse}</p>
                    <Badge tone="indigo">{w.skus} SKUs</Badge>
                  </div>
                  <p className="mt-0.5 text-xs text-ink-500">
                    {num(w.units)} units · {money(w.value)}
                  </p>
                </li>
              ))}
            </ul>
          </Card>

          <Card className="p-5">
            <h3 className="text-sm font-bold text-ink-800">Movement log</h3>
            <ul className="mt-3 max-h-[420px] space-y-1.5 overflow-y-auto pr-1">
              {moves.map((m, i) => (
                <li key={i} className="rounded-lg border border-ink-100 px-3 py-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-ink-700 truncate">{m.product_name}</span>
                    <span className={`font-bold tabular-nums shrink-0 ${m.delta >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                      {m.delta >= 0 ? '+' : ''}{num(m.delta, 0)}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between text-[11px] text-ink-400">
                    <span>{m.reason}{m.warehouse ? ` · ${m.warehouse}` : ''}{m.actor ? ` · ${m.actor}` : ''}</span>
                    <span>{fmtDate(m.created_at)}</span>
                  </div>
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
