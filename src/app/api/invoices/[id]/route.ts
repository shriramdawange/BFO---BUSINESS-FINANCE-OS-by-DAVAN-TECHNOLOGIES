import { db, tx } from '@/lib/db';
import { guard, json, err, readJson } from '@/lib/api';
import { postInvoice, reverseJournal, moveStock } from '@/lib/accounting';
import { computeLine, effectiveStatus } from '@/lib/gst';
import { writeAudit } from '@/lib/audit';

type Params = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Params) {
  const ctx = await guard(req, 'invoice:view');
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const invoice = db.prepare('SELECT * FROM invoices WHERE id = ? AND org_id = ?').get(id, ctx.orgId) as
    | Record<string, unknown>
    | undefined;
  if (!invoice) return err('Invoice not found', 404);
  const items = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY sort').all(id);
  const payments = db.prepare('SELECT * FROM payments WHERE invoice_id = ? ORDER BY paid_date').all(id);
  const org = db
    .prepare('SELECT name, legal_name, gstin, pan, address, state_code, state_name, email, phone, bank_name, bank_account, bank_ifsc, invoice_prefix FROM organizations WHERE id = ?')
    .get(ctx.orgId);
  const journal = db
    .prepare(
      `SELECT je.id, je.entry_date, je.memo, je.ref_type FROM journal_entries je
       WHERE je.org_id = ? AND je.ref_type IN ('INVOICE','REVERSAL') AND (je.ref_id = ? OR je.ref_id IN
         (SELECT id FROM journal_entries WHERE ref_id = ?)) ORDER BY je.entry_date`,
    )
    .all(ctx.orgId, id, id);
  return json({
    invoice: { ...invoice, effective_status: effectiveStatus(invoice as never) },
    items,
    payments,
    org,
    journal,
  });
}

export async function PATCH(req: Request, { params }: Params) {
  const ctx = await guard(req, 'invoice:edit');
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const inv = db.prepare('SELECT * FROM invoices WHERE id = ? AND org_id = ?').get(id, ctx.orgId) as
    | Record<string, any>
    | undefined;
  if (!inv) return err('Invoice not found', 404);
  const b = await readJson(req);

  if (b.action === 'cancel') {
    if (inv.status === 'CANCELLED') return err('Already cancelled', 409);
    tx(() => {
      if (inv.status !== 'DRAFT') {
        reverseJournal(ctx.orgId, 'INVOICE', id, new Date().toISOString().slice(0, 10), `Cancellation of ${inv.number}`);
        // return stock
        const items = db.prepare('SELECT product_id, qty FROM invoice_items WHERE invoice_id = ?').all(id) as Array<{
          product_id: string | null;
          qty: number;
        }>;
        for (const it of items) {
          if (!it.product_id) continue;
          moveStock({
            orgId: ctx.orgId,
            productId: it.product_id,
            warehouseId: null,
            delta: it.qty,
            reason: 'RETURN',
            refType: 'INVOICE',
            refId: id,
            note: `Cancelled ${inv.number}`,
            createdBy: ctx.auth.user.id,
          });
        }
      }
      db.prepare("UPDATE invoices SET status = 'CANCELLED', updated_at = datetime('now') WHERE id = ?").run(id);
    });
    writeAudit({ orgId: ctx.orgId, userId: ctx.auth.user.id, userName: ctx.auth.user.name, action: 'INVOICE_CANCELLED', entity: 'invoice', entityId: id, details: { number: inv.number } });
    return json({ ok: true });
  }

  // Editable fields only while DRAFT
  if (inv.status !== 'DRAFT') return err('Only draft invoices can be edited', 409);
  db.prepare(
    `UPDATE invoices SET customer_name = COALESCE(?, customer_name), issue_date = COALESCE(?, issue_date),
      due_date = COALESCE(?, due_date), notes = COALESCE(?, notes), updated_at = datetime('now')
     WHERE id = ? AND org_id = ?`,
  ).run(b.customer_name ?? null, b.issue_date ?? null, b.due_date ?? null, b.notes ?? null, id, ctx.orgId);
  return json({ ok: true });
}

export async function DELETE(req: Request, { params }: Params) {
  const ctx = await guard(req, 'invoice:delete');
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const inv = db.prepare('SELECT * FROM invoices WHERE id = ? AND org_id = ?').get(id, ctx.orgId) as
    | Record<string, any>
    | undefined;
  if (!inv) return err('Invoice not found', 404);
  const paid = db.prepare('SELECT COUNT(*) c FROM payments WHERE invoice_id = ?').get(id) as { c: number };
  if (paid.c > 0) return err('Invoice has payments recorded — cancel it instead', 409);
  tx(() => {
    if (inv.status !== 'DRAFT') {
      reverseJournal(ctx.orgId, 'INVOICE', id, new Date().toISOString().slice(0, 10), `Reversal of deleted ${inv.number}`);
      const items = db.prepare('SELECT product_id, qty FROM invoice_items WHERE invoice_id = ?').all(id) as Array<{
        product_id: string | null;
        qty: number;
      }>;
      for (const it of items) {
        if (!it.product_id) continue;
        moveStock({ orgId: ctx.orgId, productId: it.product_id, warehouseId: null, delta: it.qty, reason: 'RETURN', refType: 'INVOICE', refId: id, note: `Deleted ${inv.number}`, createdBy: ctx.auth.user.id });
      }
    }
    db.prepare('DELETE FROM invoices WHERE id = ? AND org_id = ?').run(id, ctx.orgId);
  });
  writeAudit({ orgId: ctx.orgId, userId: ctx.auth.user.id, userName: ctx.auth.user.name, action: 'INVOICE_DELETED', entity: 'invoice', entityId: id, details: { number: inv.number } });
  return json({ ok: true });
}
