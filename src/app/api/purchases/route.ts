import { db, tx } from '@/lib/db';
import { guard, json, err, readJson } from '@/lib/api';
import { newId } from '@/lib/crypto';
import { nextDocNumber, postPurchase, moveStock } from '@/lib/accounting';
import { computeLine } from '@/lib/gst';
import { round2, todayISO, addDays } from '@/lib/format';
import { writeAudit } from '@/lib/audit';

export async function GET(req: Request) {
  const ctx = await guard(req, 'purchase:view');
  if (ctx instanceof Response) return ctx;
  const q = ctx.url.searchParams.get('q') || '';
  const source = ctx.url.searchParams.get('source');
  let sql = `SELECT p.*, (SELECT COUNT(*) FROM purchase_items WHERE purchase_id = p.id) AS item_count
             FROM purchases p WHERE p.org_id = ?`;
  const args: any[] = [ctx.orgId];
  if (q) {
    sql += ' AND (p.number LIKE ? OR p.supplier_name LIKE ?)';
    args.push(`%${q}%`, `%${q}%`);
  }
  if (source) {
    sql += ' AND p.source = ?';
    args.push(source);
  }
  sql += ' ORDER BY p.invoice_date DESC, p.rowid DESC LIMIT 300';
  return json({ purchases: db.prepare(sql).all(...args) });
}

export async function POST(req: Request) {
  const ctx = await guard(req, 'purchase:create');
  if (ctx instanceof Response) return ctx;
  const b = await readJson(req);
  const itemsIn: any[] = Array.isArray(b.items) ? b.items : [];
  if (!itemsIn.length) return err('Add at least one line item', 422);

  const org = db
    .prepare('SELECT state_code FROM organizations WHERE id = ?')
    .get(ctx.orgId) as { state_code: string };

  let supplierName = String(b.supplier_name || '').trim();
  let supplierGstin: string | null = b.supplier_gstin ?? null;
  let supplierId: string | null = null;
  let supplierState = org.state_code;

  if (b.supplier_id) {
    const s = db
      .prepare('SELECT id, name, gstin, state_code FROM suppliers WHERE id = ? AND org_id = ?')
      .get(b.supplier_id, ctx.orgId) as
      | { id: string; name: string; gstin: string | null; state_code: string }
      | undefined;
    if (!s) return err('Supplier not found', 404);
    supplierId = s.id;
    supplierName = s.name;
    supplierGstin = s.gstin;
    supplierState = s.state_code;
  }

  // Duplicate supplier invoice detection (tenant-scoped): same supplier + same bill number.
  const refNo = String(b.supplier_invoice_no || b.number || '').trim();
  if (refNo && !b.force) {
    const dup = db
      .prepare(
        `SELECT number, invoice_date, supplier_name FROM purchases
         WHERE org_id = ? AND status != 'CANCELLED'
           AND (upper(number) = upper(?) OR upper(COALESCE(supplier_invoice_no,'')) = upper(?))
           AND (
             (COALESCE(?, '') != '' AND upper(COALESCE(supplier_gstin,'')) = upper(?))
             OR (COALESCE(?, '') = '' AND lower(supplier_name) = lower(?))
           )
         LIMIT 1`,
      )
      .get(
        ctx.orgId, refNo, refNo,
        supplierGstin || '', supplierGstin || '',
        supplierGstin || '', supplierName || '',
      ) as { number: string; invoice_date: string; supplier_name: string } | undefined;
    if (dup) {
      return err(
        `Possible duplicate: supplier bill ${refNo} already recorded as ${dup.number} (${dup.supplier_name}, ${dup.invoice_date}). Resubmit with force: true to keep both.`,
        409,
        { code: 'DUPLICATE_PURCHASE', existing: dup },
      );
    }
  }
  if (!supplierName) return err('Select a supplier or enter a supplier name', 422);

  const interState = supplierState !== org.state_code;
  const invoiceDate = String(b.invoice_date || todayISO());

  const items: Array<{
    product_id: string | null;
    description: string;
    hsn: string | null;
    unit: string;
    qty: number;
    unit_price: number;
    gst_rate: number;
  }> = [];
  for (const raw of itemsIn) {
    const qty = Number(raw.qty);
    const price = Number(raw.unit_price);
    if (!raw.description) return err('Every line needs a description', 422);
    if (!Number.isFinite(qty) || qty <= 0) return err(`Invalid quantity for "${raw.description}"`, 422);
    if (!Number.isFinite(price) || price < 0) return err(`Invalid price for "${raw.description}"`, 422);
    let productId: string | null = null;
    let hsn = raw.hsn_code ?? null;
    let unit = raw.unit || 'PCS';
    let gstRate = Number(raw.gst_rate) || 0;
    if (raw.product_id) {
      const p = db
        .prepare('SELECT id, hsn_code, unit, gst_rate FROM products WHERE id = ? AND org_id = ?')
        .get(raw.product_id, ctx.orgId) as
        | { id: string; hsn_code: string | null; unit: string; gst_rate: number }
        | undefined;
      if (!p) return err('Selected product was not found in this business', 404);
      productId = p.id;
      hsn = hsn || p.hsn_code;
      unit = p.unit;
      if (raw.gst_rate === undefined || raw.gst_rate === null || raw.gst_rate === '') gstRate = p.gst_rate;
    }
    items.push({
      product_id: productId,
      description: String(raw.description).slice(0, 300),
      hsn,
      unit,
      qty,
      unit_price: price,
      gst_rate: gstRate,
    });
  }

  const totals = items.reduce(
    (acc, it) => {
      const r = computeLine(it, interState);
      return { subtotal: round2(acc.subtotal + r.taxable), tax_total: round2(acc.tax_total + r.tax) };
    },
    { subtotal: 0, tax_total: 0 },
  );
  const gross = round2(totals.subtotal + totals.tax_total);
  const total = Math.round(gross);
  const roundOff = round2(total - gross);

  const purchaseId = newId('pur');
  const providedNo = String(b.number || '').trim();
  let number = providedNo || nextDocNumber(ctx.orgId, 'PURCHASE');
  if (providedNo) {
    // org-unique doc number: on collision (force override / same bill no from
    // another supplier) keep our own sequence; supplier bill no stays in
    // supplier_invoice_no for duplicate detection.
    const clash = db
      .prepare('SELECT number FROM purchases WHERE org_id = ? AND number = ?')
      .get(ctx.orgId, providedNo);
    if (clash) number = nextDocNumber(ctx.orgId, 'PURCHASE');
  }

  try {
    tx(() => {
      db.prepare(
        `INSERT INTO purchases (id, org_id, number, supplier_id, supplier_name, supplier_gstin, invoice_date, due_date,
          status, source, ocr_confidence, subtotal, tax_total, round_off, total, amount_paid, notes, raw_text, created_by, supplier_invoice_no)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'RECEIVED', ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
      ).run(
        purchaseId,
        ctx.orgId,
        number,
        supplierId,
        supplierName,
        supplierGstin,
        invoiceDate,
        String(b.due_date || addDays(invoiceDate, 30)),
        b.source === 'OCR' ? 'OCR' : 'MANUAL',
        b.ocr_confidence != null ? Number(b.ocr_confidence) : null,
        totals.subtotal,
        totals.tax_total,
        roundOff,
        total,
        b.notes || null,
        b.raw_text || null,
        ctx.auth.user.id,
        refNo || null,
      );
      items.forEach((it, i) => {
        const r = computeLine(it, interState);
        db.prepare(
          `INSERT INTO purchase_items (id, purchase_id, product_id, description, hsn_code, unit, qty, unit_price,
            gst_rate, line_net, tax_amount, line_total, sort)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          newId('pi'),
          purchaseId,
          it.product_id,
          it.description,
          it.hsn,
          it.unit,
          it.qty,
          it.unit_price,
          it.gst_rate,
          r.taxable,
          r.tax,
          round2(r.taxable + r.tax),
          i,
        );
        if (it.product_id) {
          // Maintain moving weighted-average unit cost for catalogue inventory.
          // Quantity is read before this receipt is added to stock.
          const product = db
            .prepare('SELECT purchase_price FROM products WHERE id = ? AND org_id = ?')
            .get(it.product_id, ctx.orgId) as { purchase_price: number } | undefined;
          if (!product) throw new Error('Purchase product is missing or belongs to another organisation');
          const stock = db
            .prepare('SELECT COALESCE(SUM(qty), 0) AS qty FROM inventory_levels WHERE org_id = ? AND product_id = ?')
            .get(ctx.orgId, it.product_id) as { qty: number };
          const existingQty = Math.max(0, Number(stock.qty) || 0);
          const existingCost = Math.max(0, Number(product.purchase_price) || 0);
          const nextQty = existingQty + it.qty;
          const weightedCost = nextQty > 0
            ? round2(((existingQty * existingCost) + (it.qty * it.unit_price)) / nextQty)
            : round2(it.unit_price);
          db.prepare('UPDATE products SET purchase_price = ? WHERE id = ? AND org_id = ?')
            .run(weightedCost, it.product_id, ctx.orgId);

          moveStock({
            orgId: ctx.orgId,
            productId: it.product_id,
            warehouseId: null,
            delta: it.qty,
            reason: 'PURCHASE',
            refType: 'PURCHASE',
            refId: purchaseId,
            note: `Moving-average cost updated to ${weightedCost.toFixed(2)}`,
            createdBy: ctx.auth.user.id,
          });
        }
      });
      postPurchase(
        {
          id: purchaseId,
          org_id: ctx.orgId,
          invoice_date: invoiceDate,
          number,
          supplier_id: supplierId,
          supplier_name: supplierName,
          subtotal: totals.subtotal,
          tax_total: totals.tax_total,
          total,
          created_by: ctx.auth.user.id,
        },
        items.map((it) => ({ product_id: it.product_id, line_net: it.qty * it.unit_price, tax_amount: 0 })),
      );
    });
  } catch (e) {
    return err(`Could not create purchase: ${(e as Error).message}`, 500);
  }

  writeAudit({ orgId: ctx.orgId, userId: ctx.auth.user.id, userName: ctx.auth.user.name, action: 'PURCHASE_CREATED', entity: 'purchase', entityId: purchaseId, details: { number, total, source: b.source } });
  return json({ id: purchaseId, number }, 201);
}
