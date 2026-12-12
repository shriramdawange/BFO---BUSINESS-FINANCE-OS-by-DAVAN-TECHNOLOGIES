import { db, tx } from '@/lib/db';
import { guard, json, err } from '@/lib/api';
import { postInvoice, moveStock } from '@/lib/accounting';
import { writeAudit } from '@/lib/audit';

type Params = { params: Promise<{ id: string }> };

/** Finalise a DRAFT invoice: posts the journal entry and decrements stock. */
export async function POST(req: Request, { params }: Params) {
  const ctx = await guard(req, 'invoice:create');
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const inv = db.prepare('SELECT * FROM invoices WHERE id = ? AND org_id = ?').get(id, ctx.orgId) as
    | Record<string, any>
    | undefined;
  if (!inv) return err('Invoice not found', 404);
  if (inv.status !== 'DRAFT') return err('Invoice is already sent', 409);

  const items = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ?').all(id) as Array<Record<string, any>>;
  tx(() => {
    postInvoice(
      {
        id,
        org_id: ctx.orgId,
        issue_date: inv.issue_date,
        number: inv.number,
        customer_id: inv.customer_id,
        subtotal: inv.subtotal,
        tax_total: inv.tax_total,
        total: inv.total,
        created_by: ctx.auth.user.id,
      },
      items.map((it) => ({ product_id: it.product_id, qty: Number(it.qty), line_net: Number(it.line_net), tax_amount: Number(it.tax_amount) })),
    );
    for (const it of items) {
      if (!it.product_id) continue;
      moveStock({
        orgId: ctx.orgId,
        productId: it.product_id,
        warehouseId: null,
        delta: -Number(it.qty),
        reason: 'SALE',
        refType: 'INVOICE',
        refId: id,
        createdBy: ctx.auth.user.id,
      });
    }
    db.prepare("UPDATE invoices SET status = 'SENT', updated_at = datetime('now') WHERE id = ?").run(id);
  });
  writeAudit({ orgId: ctx.orgId, userId: ctx.auth.user.id, userName: ctx.auth.user.name, action: 'INVOICE_SENT', entity: 'invoice', entityId: id, details: { number: inv.number } });
  return json({ ok: true });
}
