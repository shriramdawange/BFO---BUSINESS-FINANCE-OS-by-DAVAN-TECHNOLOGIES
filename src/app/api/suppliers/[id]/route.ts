import { db } from '@/lib/db';
import { guard, json, err, readJson } from '@/lib/api';
import { isValidGstin, STATE_CODES } from '@/lib/gst';
import { writeAudit } from '@/lib/audit';

type Params = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Params) {
  const ctx = await guard(req, 'purchase:view');
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const row = db.prepare('SELECT * FROM suppliers WHERE id = ? AND org_id = ?').get(id, ctx.orgId);
  if (!row) return err('Supplier not found', 404);
  const purchases = db
    .prepare(
      `SELECT id, number, invoice_date, status, total, amount_paid, source
       FROM purchases WHERE org_id = ? AND supplier_id = ? ORDER BY invoice_date DESC LIMIT 50`,
    )
    .all(ctx.orgId, id);
  return json({ supplier: row, purchases });
}

export async function PATCH(req: Request, { params }: Params) {
  const ctx = await guard(req, 'party:manage');
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const existing = db.prepare('SELECT id FROM suppliers WHERE id = ? AND org_id = ?').get(id, ctx.orgId);
  if (!existing) return err('Supplier not found', 404);
  const b = await readJson(req);
  const gstin = b.gstin !== undefined ? String(b.gstin || '').toUpperCase().trim() || null : undefined;
  if (gstin && !isValidGstin(gstin)) return err('GSTIN format is invalid', 422);
  const stateCode = gstin ? gstin.slice(0, 2) : b.state_code;
  db.prepare(
    `UPDATE suppliers SET name = COALESCE(?, name), gstin = COALESCE(?, gstin),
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
  writeAudit({ orgId: ctx.orgId, userId: ctx.auth.user.id, userName: ctx.auth.user.name, action: 'SUPPLIER_UPDATED', entity: 'supplier', entityId: id });
  return json({ ok: true });
}

export async function DELETE(req: Request, { params }: Params) {
  const ctx = await guard(req, 'party:manage');
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const linked = db
    .prepare('SELECT COUNT(*) c FROM purchases WHERE org_id = ? AND supplier_id = ?')
    .get(ctx.orgId, id) as { c: number };
  if (linked.c > 0) return err(`Supplier has ${linked.c} purchases — archive instead of deleting`, 409);
  db.prepare('DELETE FROM suppliers WHERE id = ? AND org_id = ?').run(id, ctx.orgId);
  writeAudit({ orgId: ctx.orgId, userId: ctx.auth.user.id, userName: ctx.auth.user.name, action: 'SUPPLIER_DELETED', entity: 'supplier', entityId: id });
  return json({ ok: true });
}
