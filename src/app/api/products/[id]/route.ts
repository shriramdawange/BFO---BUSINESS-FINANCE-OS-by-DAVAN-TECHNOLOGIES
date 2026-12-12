import { db } from '@/lib/db';
import { guard, json, err, readJson } from '@/lib/api';
import { writeAudit } from '@/lib/audit';

type Params = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Params) {
  const ctx = await guard(req, 'invoice:view');
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const product = db.prepare('SELECT * FROM products WHERE id = ? AND org_id = ?').get(id, ctx.orgId);
  if (!product) return err('Product not found', 404);
  const levels = db
    .prepare(
      `SELECT il.qty, w.name AS warehouse, w.location FROM inventory_levels il
       JOIN warehouses w ON w.id = il.warehouse_id WHERE il.product_id = ?`,
    )
    .all(id);
  const moves = db
    .prepare(
      `SELECT delta, reason, ref_type, note, created_at FROM stock_moves
       WHERE product_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 30`,
    )
    .all(id);
  return json({ product, levels, moves });
}

export async function PATCH(req: Request, { params }: Params) {
  const ctx = await guard(req, 'product:manage');
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const existing = db.prepare('SELECT id, sku FROM products WHERE id = ? AND org_id = ?').get(id, ctx.orgId) as
    | { id: string; sku: string }
    | undefined;
  if (!existing) return err('Product not found', 404);
  const b = await readJson(req);
  if (b.sku && String(b.sku).toUpperCase() !== existing.sku) {
    const dup = db
      .prepare('SELECT id FROM products WHERE org_id = ? AND sku = ? AND id != ?')
      .get(ctx.orgId, String(b.sku).toUpperCase(), id);
    if (dup) return err('SKU already in use', 409);
  }
  let imageUrl: string | null | undefined;
  if (b.image_file && typeof b.image_file === 'string') {
    if (b.image_file.length > 700_000) return err('Image too large (max ~500KB)', 422);
    imageUrl = b.image_file;
  } else if (b.image_url !== undefined) {
    imageUrl = b.image_url || null;
  }
  db.prepare(
    `UPDATE products SET sku = COALESCE(?, sku), name = COALESCE(?, name), description = COALESCE(?, description),
      hsn_code = COALESCE(?, hsn_code), unit = COALESCE(?, unit), gst_rate = COALESCE(?, gst_rate),
      sale_price = COALESCE(?, sale_price), purchase_price = COALESCE(?, purchase_price),
      reorder_level = COALESCE(?, reorder_level), status = COALESCE(?, status), image_url = COALESCE(?, image_url), barcode = COALESCE(?, barcode)
     WHERE id = ? AND org_id = ?`,
  ).run(
    b.sku ? String(b.sku).toUpperCase() : null,
    b.name ?? null,
    b.description ?? null,
    b.hsn_code ?? null,
    b.unit ?? null,
    b.gst_rate != null ? Number(b.gst_rate) : null,
    b.sale_price != null ? Number(b.sale_price) : null,
    b.purchase_price != null ? Number(b.purchase_price) : null,
    b.reorder_level != null ? Number(b.reorder_level) : null,
    b.status ?? null,
    imageUrl ?? null,
    b.barcode !== undefined ? (b.barcode ? String(b.barcode).trim().toUpperCase().slice(0, 32) : null) : null,
    id,
    ctx.orgId,
  );
  writeAudit({ orgId: ctx.orgId, userId: ctx.auth.user.id, userName: ctx.auth.user.name, action: 'PRODUCT_UPDATED', entity: 'product', entityId: id });
  return json({ ok: true });
}

export async function DELETE(req: Request, { params }: Params) {
  const ctx = await guard(req, 'product:manage');
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const used = db
    .prepare(
      `SELECT (SELECT COUNT(*) FROM invoice_items WHERE product_id = ?) i,
              (SELECT COUNT(*) FROM purchase_items WHERE product_id = ?) p`,
    )
    .get(id, id) as { i: number; p: number };
  if (used.i + used.p > 0) {
    return err('Product is referenced in invoices/purchases — set status to INACTIVE instead', 409);
  }
  db.prepare('DELETE FROM inventory_levels WHERE product_id = ?').run(id);
  db.prepare('DELETE FROM products WHERE id = ? AND org_id = ?').run(id, ctx.orgId);
  writeAudit({ orgId: ctx.orgId, userId: ctx.auth.user.id, userName: ctx.auth.user.name, action: 'PRODUCT_DELETED', entity: 'product', entityId: id });
  return json({ ok: true });
}
