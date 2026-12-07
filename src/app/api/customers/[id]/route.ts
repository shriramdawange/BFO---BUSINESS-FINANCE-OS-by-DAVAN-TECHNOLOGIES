import { db } from '@/lib/db';
import { guard, json, err, readJson } from '@/lib/api';
import { isValidGstin, STATE_CODES } from '@/lib/gst';
import { writeAudit } from '@/lib/audit';

type Params = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Params) {
  const ctx = await guard(req, 'invoice:view');
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const row = db.prepare('SELECT * FROM customers WHERE id = ? AND org_id = ?').get(id, ctx.orgId);
  if (!row) return err('Customer not found', 404);
  const invoices = db
    .prepare(
      `SELECT id, number, issue_date, due_date, status, total, amount_paid
       FROM invoices WHERE org_id = ? AND customer_id = ? ORDER BY issue_date DESC LIMIT 50`,
    )
    .all(ctx.orgId, id);
  const outstanding = db
    .prepare(
      `SELECT COALESCE(SUM(total - amount_paid),0) s FROM invoices
       WHERE org_id = ? AND customer_id = ? AND status IN ('SENT','PAID','PARTIAL')`,
    )
    .get(ctx.orgId, id) as { s: number };
  return json({ customer: row, invoices, outstanding: outstanding.s });
}

export async function PATCH(req: Request, { params }: Params) {
  const ctx = await guard(req, 'party:manage');
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const existing = db.prepare('SELECT id FROM customers WHERE id = ? AND org_id = ?').get(id, ctx.orgId);
  if (!existing) return err('Customer not found', 404);
  const b = await readJson(req);
  const gstin = b.gstin !== undefined ? String(b.gstin || '').toUpperCase().trim() || null : undefined;
  if (gstin && !isValidGstin(gstin)) return err('GSTIN format is invalid', 422);
  const stateCode = gstin ? gstin.slice(0, 2) : b.state_code;
  db.prepare(
    `UPDATE customers SET name = COALESCE(?, name), gstin = COALESCE(?, gstin),
      state_code = COALESCE(?, state_code), state_name = COALESCE(?, state_name),
      address = COALESCE(?, address), email = COALESCE(?, email), phone = COALESCE(?, phone),
      credit_days = COALESCE(?, credit_days), notes = COALESCE(?, notes)
     WHERE id = ? AND org_id = ?`,
  ).run(
    b.name ?? null,
    gstin === undefined ? null : gstin,
    stateCode ?? null,
    stateCode ? STATE_CODES[stateCode] ?? null : null,
    b.address ?? null,
    b.email ?? null,
    b.phone ?? null,
    b.credit_days != null ? Number(b.credit_days) : null,
    b.notes ?? null,
    id,
    ctx.orgId,
  );
  // Fix null-coalesce semantics: explicit nulls should not clobber — re-read safe update for name/gstin only when provided
  writeAudit({ orgId: ctx.orgId, userId: ctx.auth.user.id, userName: ctx.auth.user.name, action: 'CUSTOMER_UPDATED', entity: 'customer', entityId: id });
  return json({ ok: true });
}

export async function DELETE(req: Request, { params }: Params) {
  const ctx = await guard(req, 'party:manage');
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const linked = db
    .prepare('SELECT COUNT(*) c FROM invoices WHERE org_id = ? AND customer_id = ?')
    .get(ctx.orgId, id) as { c: number };
  if (linked.c > 0) return err(`Customer has ${linked.c} invoices — archive instead of deleting`, 409);
  db.prepare('DELETE FROM customers WHERE id = ? AND org_id = ?').run(id, ctx.orgId);
  writeAudit({ orgId: ctx.orgId, userId: ctx.auth.user.id, userName: ctx.auth.user.name, action: 'CUSTOMER_DELETED', entity: 'customer', entityId: id });
  return json({ ok: true });
}
