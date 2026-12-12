import { db, tx } from '@/lib/db';
import { guard, json, err, readJson } from '@/lib/api';
import { newId } from '@/lib/crypto';
import { postPayment } from '@/lib/accounting';
import { round2, todayISO } from '@/lib/format';
import { writeAudit } from '@/lib/audit';

export async function GET(req: Request) {
  const ctx = await guard(req, 'invoice:view');
  if (ctx instanceof Response) return ctx;
  const direction = ctx.url.searchParams.get('direction');
  let sql = 'SELECT * FROM payments WHERE org_id = ?';
  const args: any[] = [ctx.orgId];
  if (direction === 'IN' || direction === 'OUT') {
    sql += ' AND direction = ?';
    args.push(direction);
  }
  sql += ' ORDER BY paid_date DESC, rowid DESC LIMIT 300';
  return json({ payments: db.prepare(sql).all(...args) });
}

/** Record a standalone payment (receipt or payout not tied to an invoice). */
export async function POST(req: Request) {
  const ctx = await guard(req, 'payment:record');
  if (ctx instanceof Response) return ctx;
  const b = await readJson(req);
  const direction = b.direction === 'OUT' ? 'OUT' : 'IN';
  const amount = Number(b.amount);
  if (!Number.isFinite(amount) || amount <= 0) return err('Enter a valid amount', 422);
  const partyName = String(b.party_name || '').trim() || (direction === 'IN' ? 'Unknown payer' : 'Unknown payee');
  const mode = String(b.mode || 'BANK').toUpperCase();
  const paidDate = String(b.paid_date || todayISO());
  const paymentId = newId('pay');

  // Optional link to open invoice / purchase
  let invoiceId: string | null = null;
  let purchaseId: string | null = null;
  let partyId: string | null = b.party_id ? String(b.party_id) : null;
  let linkedPartyName = partyName;
  let appliedAmount = 0;

  try {
    tx(() => {
      if (direction === 'IN' && b.invoice_id) {
        const inv = db.prepare('SELECT * FROM invoices WHERE id = ? AND org_id = ?').get(b.invoice_id, ctx.orgId) as
          | Record<string, any>
          | undefined;
        if (!inv) throw new Error('Invoice not found');
        const outstanding = round2(inv.total - inv.amount_paid);
        if (amount > outstanding + 0.01) throw new Error(`Amount exceeds outstanding (${outstanding})`);
        invoiceId = inv.id;
        partyId = inv.customer_id;
        linkedPartyName = inv.customer_name;
        appliedAmount = amount;
      }
      if (direction === 'OUT' && b.purchase_id) {
        const pur = db.prepare('SELECT * FROM purchases WHERE id = ? AND org_id = ?').get(b.purchase_id, ctx.orgId) as
          | Record<string, any>
          | undefined;
        if (!pur) throw new Error('Purchase not found');
        const outstanding = round2(pur.total - pur.amount_paid);
        if (amount > outstanding + 0.01) throw new Error(`Amount exceeds outstanding (${outstanding})`);
        purchaseId = pur.id;
        partyId = pur.supplier_id;
        linkedPartyName = pur.supplier_name;
        appliedAmount = amount;
      }

      db.prepare(
        `INSERT INTO payments (id, org_id, direction, party_type, party_id, party_name, invoice_id, purchase_id, amount, mode, ref_no, paid_date, notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        paymentId,
        ctx.orgId,
        direction,
        invoiceId ? 'CUSTOMER' : purchaseId ? 'SUPPLIER' : 'OTHER',
        partyId,
        linkedPartyName,
        invoiceId,
        purchaseId,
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
        direction,
        party_type: invoiceId ? 'CUSTOMER' : purchaseId ? 'SUPPLIER' : 'OTHER',
        party_id: partyId,
        party_name: linkedPartyName,
        invoice_id: invoiceId,
        amount,
        mode,
        ref_no: b.ref_no || null,
        paid_date: paidDate,
        created_by: ctx.auth.user.id,
      });
      if (invoiceId) {
        const inv = db.prepare('SELECT amount_paid, total FROM invoices WHERE id = ? AND org_id = ?')
          .get(invoiceId, ctx.orgId) as { amount_paid: number; total: number };
        const newPaid = round2(inv.amount_paid + amount);
        const nextStatus = newPaid >= inv.total - 0.01 ? 'PAID' : 'PARTIAL';
        db.prepare("UPDATE invoices SET amount_paid = ?, status = ?, updated_at = datetime('now') WHERE id = ? AND org_id = ?")
          .run(newPaid, nextStatus, invoiceId, ctx.orgId);
      }
      if (purchaseId) {
        const pur = db.prepare('SELECT amount_paid, total FROM purchases WHERE id = ?').get(purchaseId) as {
          amount_paid: number;
          total: number;
        };
        const newPaid = round2(pur.amount_paid + amount);
        db.prepare('UPDATE purchases SET amount_paid = ?, status = ? WHERE id = ?').run(
          newPaid,
          newPaid >= pur.total - 0.01 ? 'PAID' : 'RECEIVED',
          purchaseId,
        );
      }
      void appliedAmount;
    });
  } catch (e) {
    return err((e as Error).message, 422);
  }

  writeAudit({ orgId: ctx.orgId, userId: ctx.auth.user.id, userName: ctx.auth.user.name, action: direction === 'IN' ? 'PAYMENT_RECEIVED' : 'PAYMENT_MADE', entity: 'payment', entityId: paymentId, details: { amount, party: linkedPartyName } });
  return json({ id: paymentId }, 201);
}
