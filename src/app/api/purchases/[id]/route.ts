import { db, tx } from '@/lib/db';
import { guard, json, err, readJson } from '@/lib/api';
import { reverseJournal, moveStock } from '@/lib/accounting';
import { writeAudit } from '@/lib/audit';

type Params = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Params) {
  const ctx = await guard(req, 'purchase:view');
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const purchase = db.prepare('SELECT * FROM purchases WHERE id = ? AND org_id = ?').get(id, ctx.orgId);
  if (!purchase) return err('Purchase not found', 404);
  const items = db.prepare('SELECT * FROM purchase_items WHERE purchase_id = ? ORDER BY sort').all(id);
  const payments = db.prepare('SELECT * FROM payments WHERE purchase_id = ? ORDER BY paid_date').all(id);
  const org = db
    .prepare('SELECT name, legal_name, gstin, address, state_code, state_name FROM organizations WHERE id = ?')
    .get(ctx.orgId);
  return json({ purchase, items, payments, org });
}

export async function PATCH(req: Request, { params }: Params) {
  const ctx = await guard(req, 'purchase:create');
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const b = await readJson(req);
  const pur = db.prepare('SELECT * FROM purchases WHERE id = ? AND org_id = ?').get(id, ctx.orgId) as
    | Record<string, any>
    | undefined;
  if (!pur) return err('Purchase not found', 404);

  if (b.action === 'cancel') {
    tx(() => {
      reverseJournal(ctx.orgId, 'PURCHASE', id, new Date().toISOString().slice(0, 10), `Cancellation of ${pur.number}`);
      const items = db.prepare('SELECT product_id, qty FROM purchase_items WHERE purchase_id = ?').all(id) as Array<{
        product_id: string | null;
        qty: number;
      }>;
      for (const it of items) {
        if (!it.product_id) continue;
        moveStock({ orgId: ctx.orgId, productId: it.product_id, warehouseId: null, delta: -it.qty, reason: 'ADJUSTMENT', refType: 'PURCHASE', refId: id, note: `Cancelled ${pur.number}`, createdBy: ctx.auth.user.id });
      }
      db.prepare("UPDATE purchases SET status = 'CANCELLED' WHERE id = ?").run(id);
    });
    writeAudit({ orgId: ctx.orgId, userId: ctx.auth.user.id, userName: ctx.auth.user.name, action: 'PURCHASE_CANCELLED', entity: 'purchase', entityId: id });
    return json({ ok: true });
  }

  db.prepare(
    `UPDATE purchases SET number = COALESCE(?, number), invoice_date = COALESCE(?, invoice_date),
      due_date = COALESCE(?, due_date), notes = COALESCE(?, notes) WHERE id = ? AND org_id = ?`,
  ).run(b.number ?? null, b.invoice_date ?? null, b.due_date ?? null, b.notes ?? null, id, ctx.orgId);
  writeAudit({ orgId: ctx.orgId, userId: ctx.auth.user.id, userName: ctx.auth.user.name, action: 'PURCHASE_UPDATED', entity: 'purchase', entityId: id });
  return json({ ok: true });
}

export async function DELETE(req: Request, { params }: Params) {
  const ctx = await guard(req, 'purchase:delete');
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const pur = db.prepare('SELECT * FROM purchases WHERE id = ? AND org_id = ?').get(id, ctx.orgId) as
    | Record<string, any>
    | undefined;
  if (!pur) return err('Purchase not found', 404);
  const paid = db.prepare('SELECT COUNT(*) c FROM payments WHERE purchase_id = ?').get(id) as { c: number };
  if (paid.c > 0) return err('Purchase has payments — cancel instead', 409);
  tx(() => {
    reverseJournal(ctx.orgId, 'PURCHASE', id, new Date().toISOString().slice(0, 10), `Reversal of deleted ${pur.number}`);
    const items = db.prepare('SELECT product_id, qty FROM purchase_items WHERE purchase_id = ?').all(id) as Array<{
      product_id: string | null;
      qty: number;
    }>;
    for (const it of items) {
      if (!it.product_id) continue;
      moveStock({ orgId: ctx.orgId, productId: it.product_id, warehouseId: null, delta: -it.qty, reason: 'ADJUSTMENT', refType: 'PURCHASE', refId: id, note: `Deleted ${pur.number}`, createdBy: ctx.auth.user.id });
    }
    db.prepare('DELETE FROM purchases WHERE id = ? AND org_id = ?').run(id, ctx.orgId);
  });
  writeAudit({ orgId: ctx.orgId, userId: ctx.auth.user.id, userName: ctx.auth.user.name, action: 'PURCHASE_DELETED', entity: 'purchase', entityId: id });
  return json({ ok: true });
}
