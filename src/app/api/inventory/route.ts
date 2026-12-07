import { db } from '@/lib/db';
import { guard, json, err, readJson } from '@/lib/api';
import { newId } from '@/lib/crypto';
import { moveStock } from '@/lib/accounting';
import { writeAudit } from '@/lib/audit';

/** Inventory levels + low-stock view; POST performs an adjustment. */
export async function GET(req: Request) {
  const ctx = await guard(req, 'inventory:manage');
  if (ctx instanceof Response) return ctx;
  const rows = db
    .prepare(
      `SELECT p.id, p.sku, p.name, p.unit, p.reorder_level, p.purchase_price, p.status,
              COALESCE(SUM(il.qty), 0) AS stock,
              COALESCE(SUM(il.qty * p.purchase_price), 0) AS stock_value
       FROM products p
       LEFT JOIN inventory_levels il ON il.product_id = p.id
       WHERE p.org_id = ?
       GROUP BY p.id
       ORDER BY (stock <= p.reorder_level) DESC, p.name`,
    )
    .all(ctx.orgId);
  const moves = db
    .prepare(
      `SELECT s.*, p.sku, p.name AS product_name, w.name AS warehouse
       FROM stock_moves s
       JOIN products p ON p.id = s.product_id
       LEFT JOIN warehouses w ON w.id = s.warehouse_id
       WHERE s.org_id = ? ORDER BY s.created_at DESC, s.rowid DESC LIMIT 50`,
    )
    .all(ctx.orgId);
  const warehouses = db.prepare('SELECT * FROM warehouses WHERE org_id = ? ORDER BY is_default DESC').all(ctx.orgId);
  return json({ levels: rows, moves, warehouses });
}

export async function POST(req: Request) {
  const ctx = await guard(req, 'inventory:manage');
  if (ctx instanceof Response) return ctx;
  const b = await readJson(req);
  if (!b.product_id) return err('product_id is required', 422);
  const delta = Number(b.delta);
  if (!Number.isFinite(delta) || delta === 0) return err('delta must be a non-zero number', 422);
  const product = db.prepare('SELECT id, name FROM products WHERE id = ? AND org_id = ?').get(b.product_id, ctx.orgId);
  if (!product) return err('Product not found', 404);

  moveStock({
    orgId: ctx.orgId,
    productId: String(b.product_id),
    warehouseId: b.warehouse_id ? String(b.warehouse_id) : null,
    delta,
    reason: 'ADJUSTMENT',
    note: String(b.note || 'Manual adjustment'),
    createdBy: ctx.auth.user.id,
  });
  writeAudit({ orgId: ctx.orgId, userId: ctx.auth.user.id, userName: ctx.auth.user.name, action: 'STOCK_ADJUSTED', entity: 'product', entityId: String(b.product_id), details: { delta, note: b.note } });
  return json({ ok: true });
}
