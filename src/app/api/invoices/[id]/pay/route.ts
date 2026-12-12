import { db, tx } from '@/lib/db';
import { guard, json, err, readJson } from '@/lib/api';
import { newId } from '@/lib/crypto';
import { postPayment } from '@/lib/accounting';
import { round2, todayISO } from '@/lib/format';
import { writeAudit } from '@/lib/audit';
import { notify } from '@/lib/notifications';

type Params = { params: Promise<{ id: string }> };

export async function POST(req: Request, { params }: Params) {
  const ctx = await guard(req, 'payment:record');
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const b = await readJson(req);
  const inv = db.prepare('SELECT * FROM invoices WHERE id = ? AND org_id = ?').get(id, ctx.orgId) as
    | Record<string, any>
    | undefined;
  if (!inv) return err('Invoice not found', 404);
  if (inv.status === 'DRAFT') return err('Finalise the invoice before recording payment', 409);
  if (inv.status === 'CANCELLED') return err('Invoice is cancelled', 409);

  const amount = Number(b.amount);
  const outstanding = round2(inv.total - inv.amount_paid);
  if (!Number.isFinite(amount) || amount <= 0) return err('Enter a valid amount', 422);
  if (amount > outstanding + 0.01) return err(`Amount exceeds outstanding (${outstanding})`, 422);

  const mode = String(b.mode || 'BANK').toUpperCase();
  const paidDate = String(b.paid_date || todayISO());
  const paymentId = newId('pay');

  try {
    tx(() => {
      db.prepare(
        `INSERT INTO payments (id, org_id, direction, party_type, party_id, party_name, invoice_id, amount, mode, ref_no, paid_date, notes, created_by)
         VALUES (?, ?, 'IN', 'CUSTOMER', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        paymentId,
        ctx.orgId,
        inv.customer_id,
        inv.customer_name,
        id,
        amount,
        mode,
        b.ref_no || null,
        paidDate,
        b.notes || null,
        ctx.auth.user.id,
      );
      postPayment({
        id: paymentId,
        org_id: ctx.orgId,
        direction: 'IN',
        party_type: 'CUSTOMER',
        party_id: inv.customer_id,
        party_name: inv.customer_name,
        invoice_id: id,
        amount,
        mode,
        ref_no: b.ref_no || null,
        paid_date: paidDate,
        created_by: ctx.auth.user.id,
      });
      const newPaid = round2(inv.amount_paid + amount);
      const nextStatus = newPaid >= inv.total - 0.01 ? 'PAID' : 'PARTIAL';
      db.prepare("UPDATE invoices SET amount_paid = ?, status = ?, updated_at = datetime('now') WHERE id = ? AND org_id = ?")
        .run(newPaid, nextStatus, id, ctx.orgId);
    });
  } catch (e) {
    return err(`Could not record payment: ${(e as Error).message}`, 500);
  }

  writeAudit({ orgId: ctx.orgId, userId: ctx.auth.user.id, userName: ctx.auth.user.name, action: 'PAYMENT_RECEIVED', entity: 'payment', entityId: paymentId, details: { invoice: inv.number, amount } });
  notify({
    orgId: ctx.orgId,
    type: 'PAYMENT_RECEIVED',
    title: `Payment of ₹${round2(amount)} received`,
    body: `${inv.customer_name} · ${inv.number} · ${mode}`,
    link: `/invoices/${id}`,
  });
  return json({ ok: true, paymentId }, 201);
}
