import { db, tx } from '@/lib/db';
import { guard, json, err, readJson } from '@/lib/api';
import { newId } from '@/lib/crypto';
import { nextDocNumber, postInvoice, postPayment, moveStock } from '@/lib/accounting';
import { computeLine, effectiveStatus } from '@/lib/gst';
import { round2, todayISO, addDays } from '@/lib/format';
import { writeAudit } from '@/lib/audit';
import { notifyLowStockIfAny } from '@/lib/notifications';

export async function GET(req: Request) {
  const ctx = await guard(req, 'invoice:view');
  if (ctx instanceof Response) return ctx;
  const status = ctx.url.searchParams.get('status');
  const q = ctx.url.searchParams.get('q') || '';
  let sql = `SELECT i.*, (SELECT COUNT(*) FROM invoice_items WHERE invoice_id = i.id) AS item_count
             FROM invoices i WHERE i.org_id = ?`;
  const args: any[] = [ctx.orgId];
  if (status && status !== 'ALL') {
    if (status === 'OVERDUE') {
      sql += ` AND i.status IN ('SENT','PAID','PARTIAL') AND i.due_date < ? AND i.amount_paid < i.total`;
      args.push(todayISO());
    } else {
      sql += ' AND i.status = ?';
      args.push(status);
    }
  }
  if (q) {
    sql += ' AND (i.number LIKE ? OR i.customer_name LIKE ?)';
    args.push(`%${q}%`, `%${q}%`);
  }
  sql += ' ORDER BY i.issue_date DESC, i.rowid DESC LIMIT 300';
  const rows = db.prepare(sql).all(...args) as Array<Record<string, unknown>>;
  const withStatus = rows.map((r) => ({ ...r, effective_status: effectiveStatus(r as never) }));
  return json({ invoices: withStatus });
}

export async function POST(req: Request) {
  const ctx = await guard(req, 'invoice:create');
  if (ctx instanceof Response) return ctx;
  const b = await readJson(req);
  const itemsIn: any[] = Array.isArray(b.items) ? b.items : [];
  if (!itemsIn.length) return err('Add at least one line item', 422);

  const org = db
    .prepare('SELECT state_code, state_name FROM organizations WHERE id = ?')
    .get(ctx.orgId) as { state_code: string; state_name: string };

  let customerName = String(b.customer_name || '').trim();
  let customerGstin: string | null = b.customer_gstin ?? null;
  let posCode = String(b.pos_state_code || org.state_code);
  let posName = String(b.pos_state_name || org.state_name);
  let customerId: string | null = null;

  if (b.customer_id) {
    const c = db
      .prepare('SELECT id, name, gstin, state_code, state_name FROM customers WHERE id = ? AND org_id = ?')
      .get(b.customer_id, ctx.orgId) as
      | { id: string; name: string; gstin: string | null; state_code: string; state_name: string }
      | undefined;
    if (!c) return err('Customer not found', 404);
    customerId = c.id;
    customerName = c.name;
    customerGstin = c.gstin;
    posCode = c.state_code;
    posName = c.state_name;
  }
  if (b.pos_state_code) {
    posCode = String(b.pos_state_code);
    posName = String(b.pos_state_name || posCode);
  }
  if (!customerName) return err('Select a customer or enter a customer name', 422);

  const interState = posCode !== org.state_code;
  const issueDate = String(b.issue_date || todayISO());
  const dueDate = String(b.due_date || addDays(issueDate, 30));

  // Validate & normalise items
  const items: Array<{
    product_id: string | null;
    description: string;
    hsn: string | null;
    unit: string;
    qty: number;
    unit_price: number;
    discount_pct: number;
    gst_rate: number;
  }> = [];
  for (const raw of itemsIn) {
    const qty = Number(raw.qty);
    const price = Number(raw.unit_price);
    if (!raw.description && !raw.product_id) return err('Every line needs a description', 422);
    if (!Number.isFinite(qty) || qty <= 0) return err(`Invalid quantity for "${raw.description || 'item'}"`, 422);
    if (!Number.isFinite(price) || price < 0) return err(`Invalid price for "${raw.description}"`, 422);
    let productId: string | null = null;
    let pName: string | null = null;
    let hsn = raw.hsn_code ?? null;
    let unit = raw.unit || 'PCS';
    let gstRate = Number(raw.gst_rate) || 0;
    if (raw.product_id) {
      const p = db
        .prepare('SELECT id, name, hsn_code, unit, gst_rate FROM products WHERE id = ? AND org_id = ?')
        .get(raw.product_id, ctx.orgId) as
        | { id: string; name: string; hsn_code: string | null; unit: string; gst_rate: number }
        | undefined;
      if (!p) return err('Product not found in catalogue', 404);
      productId = p.id;
      pName = p.name;
      hsn = hsn || p.hsn_code;
      unit = p.unit;
      if (raw.gst_rate === undefined || raw.gst_rate === null || raw.gst_rate === '') gstRate = p.gst_rate;
    }
    items.push({
      product_id: productId,
      description: String(raw.description || pName || 'Item').slice(0, 300),
      hsn,
      unit,
      qty,
      unit_price: price,
      discount_pct: Number(raw.discount_pct) || 0,
      gst_rate: gstRate,
    });
  }

  const totals = items.reduce(
    (acc, it) => {
      const r = computeLine(it, interState);
      return {
        subtotal: round2(acc.subtotal + r.taxable),
        tax_total: round2(acc.tax_total + r.tax),
        discount_total: round2(acc.discount_total + it.qty * it.unit_price * (it.discount_pct / 100)),
      };
    },
    { subtotal: 0, tax_total: 0, discount_total: 0 },
  );
  const gross = round2(totals.subtotal + totals.tax_total);
  const total = Math.round(gross);
  const roundOff = round2(total - gross);
  const status = b.status === 'DRAFT' ? 'DRAFT' : 'SENT';

  const invoiceId = newId('inv');
  const number = nextDocNumber(ctx.orgId, 'INVOICE');

  try {
    tx(() => {
      db.prepare(
        `INSERT INTO invoices (id, org_id, number, customer_id, customer_name, customer_gstin, issue_date, due_date,
          pos_state_code, pos_state_name, reverse_charge, status, subtotal, discount_total, tax_total, round_off,
          total, amount_paid, notes, terms, created_by, payment_mode)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
      ).run(
        invoiceId,
        ctx.orgId,
        number,
        customerId,
        customerName,
        customerGstin,
        issueDate,
        dueDate,
        posCode,
        posName,
        b.reverse_charge ? 1 : 0,
        status,
        totals.subtotal,
        totals.discount_total,
        totals.tax_total,
        roundOff,
        total,
        b.notes || null,
        b.terms || null,
        ctx.auth.user.id,
        b.payment_mode ? String(b.payment_mode).toUpperCase().slice(0, 16) : null,
      );
      items.forEach((it, i) => {
        const r = computeLine(it, interState);
        db.prepare(
          `INSERT INTO invoice_items (id, invoice_id, product_id, description, hsn_code, unit, qty, unit_price,
            discount_pct, gst_rate, line_net, tax_amount, line_total, sort)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          newId('ii'),
          invoiceId,
          it.product_id,
          it.description,
          it.hsn,
          it.unit,
          it.qty,
          it.unit_price,
          it.discount_pct,
          it.gst_rate,
          r.taxable,
          r.tax,
          round2(r.taxable + r.tax),
          i,
        );
      });
      if (status === 'SENT') {
        postInvoice(
          {
            id: invoiceId,
            org_id: ctx.orgId,
            issue_date: issueDate,
            number,
            customer_id: customerId,
            subtotal: totals.subtotal,
            tax_total: totals.tax_total,
            total,
            created_by: ctx.auth.user.id,
          },
          items.map((it) => ({ product_id: it.product_id, qty: it.qty, line_net: computeLine(it, interState).taxable, tax_amount: computeLine(it, interState).tax })),
        );
        for (const it of items) {
          if (!it.product_id) continue;
          moveStock({
            orgId: ctx.orgId,
            productId: it.product_id,
            warehouseId: null,
            delta: -it.qty,
            reason: 'SALE',
            refType: 'INVOICE',
            refId: invoiceId,
            createdBy: ctx.auth.user.id,
          });
        }
        // POS checkout: record the tender in the same commit (server-confirmed).
        if (b.pay_now && b.payment_mode && String(b.payment_mode).toUpperCase() !== 'CREDIT') {
          const payMode = String(b.payment_mode).toUpperCase();
          const paymentId = newId('pay');
          db.prepare(
            `INSERT INTO payments (id, org_id, direction, party_type, party_id, party_name, invoice_id, amount, mode, ref_no, paid_date, notes, created_by)
             VALUES (?, ?, 'IN', 'CUSTOMER', ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
          ).run(
            paymentId, ctx.orgId, customerId, customerName, invoiceId, total,
            payMode, issueDate, b.notes || null, ctx.auth.user.id,
          );
          postPayment({
            id: paymentId,
            org_id: ctx.orgId,
            direction: 'IN',
            party_type: 'CUSTOMER',
            party_id: customerId,
            party_name: customerName,
            invoice_id: invoiceId,
            amount: total,
            mode: payMode,
            paid_date: issueDate,
            created_by: ctx.auth.user.id,
          });
          db.prepare('UPDATE invoices SET amount_paid = ? WHERE id = ?').run(total, invoiceId);
        }
      }
    });
  } catch (e) {
    return err(`Could not create invoice: ${(e as Error).message}`, 500);
  }

  writeAudit({ orgId: ctx.orgId, userId: ctx.auth.user.id, userName: ctx.auth.user.name, action: 'INVOICE_CREATED', entity: 'invoice', entityId: invoiceId, details: { number, total } });
  if (status === 'SENT') {
    notifyLowStockIfAny(ctx.orgId, items.map((it) => it.product_id), `After sale ${number}`);
  }
  return json({ id: invoiceId, number }, 201);
}
