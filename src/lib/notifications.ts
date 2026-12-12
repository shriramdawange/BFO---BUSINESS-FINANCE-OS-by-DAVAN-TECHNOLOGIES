/**
 * In-app notifications: event-driven inserts + once-per-day/month signals.
 * Every insert is best-effort (never breaks the main transaction path).
 */
import { db } from './db';
import { round2, todayISO } from './format';

export interface NotifyInput {
  orgId: string;
  type: 'PAYMENT_RECEIVED' | 'LOW_STOCK' | 'OVERDUE' | 'GST_DUE' | 'SYSTEM';
  title: string;
  body: string;
  link?: string | null;
  /** One notification per org per key (dedupe across days/months). */
  dedupeKey?: string | null;
  userId?: string | null;
}

/** Best-effort insert; swallows duplicates (dedupe_key) and errors. */
export function notify(input: NotifyInput): void {
  try {
    db.prepare(
      `INSERT INTO notifications (id, org_id, user_id, type, title, body, link, dedupe_key)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      `ntf_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`,
      input.orgId,
      input.userId ?? null,
      input.type,
      input.title.slice(0, 200),
      input.body.slice(0, 500),
      input.link ?? null,
      input.dedupeKey ?? null,
    );
  } catch {
    /* duplicate or transient — ignore */
  }
}

/**
 * Lazy daily/monthly signals, generated at most once per period per org
 * (guarded by dedupe_key unique index). Called from GET /api/notifications.
 */
export function ensureSignals(orgId: string): void {
  const today = todayISO();

  // Overdue receivables — one per day
  const overdue = db
    .prepare(
      `SELECT COUNT(*) c, COALESCE(SUM(total - amount_paid),0) amt FROM invoices
       WHERE org_id = ? AND status IN ('SENT','PARTIAL') AND due_date IS NOT NULL AND due_date < ?`,
    )
    .get(orgId, today) as { c: number; amt: number };
  if (overdue.c > 0) {
    notify({
      orgId,
      type: 'OVERDUE',
      title: `${overdue.c} invoice${overdue.c > 1 ? 's are' : ' is'} past due`,
      body: `₹${round2(overdue.amt)} of receivables is overdue. Send reminders from Invoices.`,
      link: '/invoices?status=OVERDUE',
      dedupeKey: `overdue:${today}`,
    });
  }

  // GST payable for the current month — one per month (from the 10th)
  if (Number(today.slice(8, 10)) >= 10) {
    const gst = db
      .prepare(
        `SELECT
          (SELECT COALESCE(SUM(tax_total),0) FROM invoices WHERE org_id = ? AND substr(issue_date,1,7) = ? AND status IN ('SENT','PAID','PARTIAL')) -
          (SELECT COALESCE(SUM(tax_total),0) FROM purchases WHERE org_id = ? AND substr(invoice_date,1,7) = ? AND status != 'CANCELLED') AS net`,
      )
      .get(orgId, today.slice(0, 7), orgId, today.slice(0, 7)) as { net: number };
    if (gst.net > 0) {
      notify({
        orgId,
        type: 'GST_DUE',
        title: 'GST payable this month',
        body: `Net GST payable for ${today.slice(0, 7)} is ₹${round2(gst.net)}. Review GSTR-3B working in GST & Compliance.`,
        link: '/gst',
        dedupeKey: `gst:${today.slice(0, 7)}`,
      });
    }
  }
}

/** True when any of the given products is at/below its reorder level. */
export function notifyLowStockIfAny(
  orgId: string,
  productIds: Array<string | null>,
  refNote: string,
): void {
  const ids = [...new Set(productIds.filter((x): x is string => !!x))];
  if (!ids.length) return;
  try {
    const placeholders = ids.map(() => '?').join(',');
    const low = db
      .prepare(
        `SELECT p.id, p.name, p.reorder_level, COALESCE(SUM(il.qty),0) AS stock
         FROM products p LEFT JOIN inventory_levels il ON il.product_id = p.id
         WHERE p.org_id = ? AND p.id IN (${placeholders}) AND p.reorder_level > 0
         GROUP BY p.id HAVING stock <= p.reorder_level`,
      )
      .all(orgId, ...ids) as Array<{ id: string; name: string; stock: number }>;
    for (const p of low.slice(0, 3)) {
      notify({
        orgId,
        type: 'LOW_STOCK',
        title: `Low stock: ${p.name}`,
        body: `${p.stock} left (at/below reorder level). ${refNote}`,
        link: '/inventory',
        dedupeKey: `low:${p.id}:${todayISO()}`,
      });
    }
  } catch {
    /* best-effort */
  }
}
