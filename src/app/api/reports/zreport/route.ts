import { db } from '@/lib/db';
import { guard, json } from '@/lib/api';
import { round2, todayISO } from '@/lib/format';

export const runtime = 'nodejs';

/**
 * GET /api/reports/zreport?date=YYYY-MM-DD — end-of-day register summary
 * (Z-report): sales, receipts, expenses and purchases for the day.
 */
export async function GET(req: Request) {
  const ctx = await guard(req, 'reports:view');
  if (ctx instanceof Response) return ctx;
  const url = new URL(req.url);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('date') || '')
    ? url.searchParams.get('date')!
    : todayISO();
  const org = ctx.orgId;

  const sales = db
    .prepare(
      `SELECT COUNT(*) c, COALESCE(SUM(total),0) total, COALESCE(SUM(discount_total),0) discount,
              COALESCE(SUM(tax_total),0) tax
       FROM invoices WHERE org_id = ? AND issue_date = ? AND status != 'CANCELLED'`,
    )
    .get(org, date) as { c: number; total: number; discount: number; tax: number };

  const byMode = db
    .prepare(
      `SELECT COALESCE(payment_mode, 'UNSPECIFIED') mode, COUNT(*) c, COALESCE(SUM(total),0) total
       FROM invoices WHERE org_id = ? AND issue_date = ? AND status != 'CANCELLED'
       GROUP BY COALESCE(payment_mode, 'UNSPECIFIED')`,
    )
    .all(org, date) as Array<{ mode: string; c: number; total: number }>;

  const receipts = db
    .prepare(
      `SELECT mode, COUNT(*) c, COALESCE(SUM(amount),0) total FROM payments
       WHERE org_id = ? AND direction = 'IN' AND paid_date = ? GROUP BY mode`,
    )
    .all(org, date) as Array<{ mode: string; c: number; total: number }>;

  const payouts = db
    .prepare(
      `SELECT mode, COUNT(*) c, COALESCE(SUM(amount),0) total FROM payments
       WHERE org_id = ? AND direction = 'OUT' AND paid_date = ? GROUP BY mode`,
    )
    .all(org, date) as Array<{ mode: string; c: number; total: number }>;

  const expenses = db
    .prepare(
      `SELECT COUNT(*) c, COALESCE(SUM(amount),0) total FROM expenses
       WHERE org_id = ? AND spent_date = ? AND status = 'POSTED'`,
    )
    .get(org, date) as { c: number; total: number };

  const purchases = db
    .prepare(
      `SELECT COUNT(*) c, COALESCE(SUM(total),0) total FROM purchases
       WHERE org_id = ? AND invoice_date = ? AND status != 'CANCELLED'`,
    )
    .get(org, date) as { c: number; total: number };

  return json({
    date,
    sales: {
      count: sales.c,
      total: round2(sales.total),
      discount: round2(sales.discount),
      tax: round2(sales.tax),
      byMode: byMode.map((m) => ({ ...m, total: round2(m.total) })),
    },
    receipts: receipts.map((r) => ({ ...r, total: round2(r.total) })),
    payouts: payouts.map((r) => ({ ...r, total: round2(r.total) })),
    expenses: { count: expenses.c, total: round2(expenses.total) },
    purchases: { count: purchases.c, total: round2(purchases.total) },
    generated_at: new Date().toISOString(),
  });
}
