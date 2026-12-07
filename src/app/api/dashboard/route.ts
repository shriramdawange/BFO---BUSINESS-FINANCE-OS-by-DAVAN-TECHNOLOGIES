import { db } from '@/lib/db';
import { guard, json } from '@/lib/api';
import { round2, todayISO, daysAgo } from '@/lib/format';
import { effectiveStatus } from '@/lib/gst';

export async function GET(req: Request) {
  const ctx = await guard(req, 'invoice:view');
  if (ctx instanceof Response) return ctx;
  const org = ctx.orgId;
  const today = todayISO();

  const kpis = db
    .prepare(
      `SELECT
        (SELECT COALESCE(SUM(total),0) FROM invoices WHERE org_id = ? AND issue_date >= ? AND status != 'CANCELLED') AS revenue_30,
        (SELECT COALESCE(SUM(total - amount_paid),0) FROM invoices WHERE org_id = ? AND status IN ('SENT','PARTIAL')) AS receivables,
        (SELECT COALESCE(SUM(total - amount_paid),0) FROM purchases WHERE org_id = ? AND status = 'RECEIVED') AS payables,
        (SELECT COUNT(*) FROM invoices WHERE org_id = ? AND status IN ('SENT','PARTIAL') AND due_date < ?) AS overdue_count,
        (SELECT COALESCE(SUM(total - amount_paid),0) FROM invoices WHERE org_id = ? AND status IN ('SENT','PARTIAL') AND due_date < ?) AS overdue_amount,
        (SELECT COALESCE(SUM(total),0) FROM invoices WHERE org_id = ? AND status != 'CANCELLED') AS lifetime_revenue,
        (SELECT COUNT(*) FROM invoices WHERE org_id = ? AND status = 'DRAFT') AS drafts`,
    )
    .get(org, daysAgo(30), org, org, org, today, org, today, org, org) as Record<string, number>;

  const cash = db
    .prepare(
      `SELECT COALESCE((SELECT SUM(jl.debit - jl.credit) FROM journal_lines jl
        JOIN journal_entries je ON je.id = jl.entry_id
        JOIN accounts a ON a.id = jl.account_id
        WHERE je.org_id = ? AND a.code IN ('1000','1010')), 0) AS cash`,
    )
    .get(org) as { cash: number };

  const gst = db
    .prepare(
      `SELECT
        (SELECT COALESCE(SUM(tax_total),0) FROM invoices WHERE org_id = ? AND substr(issue_date,1,7) = ? AND status IN ('SENT','PAID','PARTIAL')) AS output,
        (SELECT COALESCE(SUM(tax_total),0) FROM purchases WHERE org_id = ? AND substr(invoice_date,1,7) = ? AND status != 'CANCELLED') AS input`,
    )
    .get(org, today.slice(0, 7), org, today.slice(0, 7)) as { output: number; input: number };

  const stock = db
    .prepare(
      `SELECT COALESCE(SUM(il.qty * p.purchase_price), 0) AS value,
              (SELECT COUNT(*) FROM (
                 SELECT p2.id FROM products p2
                 LEFT JOIN inventory_levels il2 ON il2.product_id = p2.id
                 WHERE p2.org_id = ? AND p2.reorder_level > 0
                 GROUP BY p2.id
                 HAVING COALESCE(SUM(il2.qty),0) <= p2.reorder_level
               )) AS low_count
       FROM inventory_levels il JOIN products p ON p.id = il.product_id
       WHERE il.org_id = ?`,
    )
    .get(org, org) as { value: number; low_count: number | null };

  // Recent invoices
  const recent = db
    .prepare(
      `SELECT id, number, customer_name, issue_date, due_date, status, total, amount_paid
       FROM invoices WHERE org_id = ? ORDER BY issue_date DESC, rowid DESC LIMIT 8`,
    )
    .all(org) as Array<Record<string, unknown>>;

  // Receivables aging buckets
  const openInv = db
    .prepare(
      `SELECT due_date, total - amount_paid AS due FROM invoices
       WHERE org_id = ? AND status IN ('SENT','PARTIAL') AND due_date IS NOT NULL`,
    )
    .all(org) as Array<{ due_date: string; due: number }>;
  const aging = { current: 0, d30: 0, d60: 0, d90: 0 };
  for (const i of openInv) {
    const late = Math.round((new Date(`${today}T00:00:00`).getTime() - new Date(`${i.due_date}T00:00:00`).getTime()) / 86400000);
    if (late <= 0) aging.current += i.due;
    else if (late <= 30) aging.d30 += i.due;
    else if (late <= 60) aging.d60 += i.due;
    else aging.d90 += i.due;
  }

  const topCustomers = db
    .prepare(
      `SELECT customer_name, SUM(total) AS total, COUNT(*) AS count FROM invoices
       WHERE org_id = ? AND issue_date >= ? AND status != 'CANCELLED'
       GROUP BY customer_name ORDER BY total DESC LIMIT 5`,
    )
    .all(org, daysAgo(90)) as Array<{ customer_name: string; total: number; count: number }>;

  const lowStock = db
    .prepare(
      `SELECT p.id, p.sku, p.name, p.reorder_level, COALESCE(SUM(il.qty),0) AS stock
       FROM products p LEFT JOIN inventory_levels il ON il.product_id = p.id
       WHERE p.org_id = ? AND p.reorder_level > 0
       GROUP BY p.id HAVING stock <= p.reorder_level ORDER BY stock LIMIT 6`,
    )
    .all(org);

  const upcomingTasks = db
    .prepare(
      `SELECT id, title, priority, status, due_date FROM tasks
       WHERE org_id = ? AND status != 'DONE'
       ORDER BY CASE WHEN due_date IS NULL THEN 1 ELSE 0 END, due_date LIMIT 5`,
    )
    .all(org);

  return json({
    kpis: {
      ...kpis,
      cash: round2(cash.cash),
      gst_output: round2(gst.output),
      gst_input: round2(gst.input),
      gst_net: round2(gst.output - gst.input),
      stock_value: round2(stock.value),
      low_stock_count: stock.low_count ?? 0,
    },
    aging: {
      current: round2(aging.current),
      d30: round2(aging.d30),
      d60: round2(aging.d60),
      d90: round2(aging.d90),
    },
    recent: recent.map((r) => ({ ...r, effective_status: effectiveStatus(r as never) })),
    topCustomers,
    lowStock,
    upcomingTasks,
  });
}
