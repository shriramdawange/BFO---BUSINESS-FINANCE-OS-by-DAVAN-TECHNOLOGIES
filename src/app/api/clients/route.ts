import { db } from '@/lib/db';
import { getAuth, roleFor } from '@/lib/auth';
import { json, err } from '@/lib/api';
import { todayISO } from '@/lib/format';

/**
 * Professional Services Console: organisations where the signed-in user
 * is an ACCOUNTANT, with health signals for each client.
 */
export async function GET(req: Request) {
  const auth = await getAuth();
  if (!auth) return err('Not authenticated', 401);
  void req;
  const rows = db
    .prepare(
      `SELECT o.id, o.name, o.gstin, o.state_name, m.role
       FROM memberships m JOIN organizations o ON o.id = m.org_id
       WHERE m.user_id = ? AND m.status = 'ACTIVE'
       ORDER BY o.name`,
    )
    .all(auth.user.id) as Array<{ id: string; name: string; gstin: string | null; state_name: string; role: string }>;

  const clients = rows.map((r) => {
    const openTasks = db
      .prepare("SELECT COUNT(*) c FROM tasks WHERE org_id = ? AND status != 'DONE'")
      .get(r.id) as { c: number };
    const overdueInv = db
      .prepare(
        `SELECT COUNT(*) c, COALESCE(SUM(total - amount_paid),0) s FROM invoices
         WHERE org_id = ? AND status IN ('SENT','PARTIAL') AND due_date < ?`,
      )
      .get(r.id, todayISO()) as { c: number; s: number };
    const unfiled = db
      .prepare(
        `SELECT COUNT(*) c FROM (
           SELECT DISTINCT substr(issue_date,1,7) AS period FROM invoices
             WHERE org_id = ? AND status != 'CANCELLED'
             AND substr(issue_date,1,7) NOT IN (SELECT period FROM gst_filings WHERE org_id = ? AND status = 'FILED')
           UNION
           SELECT DISTINCT period FROM gst_filings
             WHERE org_id = ? AND status != 'FILED'
             AND period NOT IN (SELECT period FROM gst_filings WHERE org_id = ? AND status = 'FILED')
         ) x`,
      )
      .get(r.id, r.id, r.id, r.id) as { c: number };
    const latestFiling = db
      .prepare(
        `SELECT period, kind, status FROM gst_filings WHERE org_id = ?
         ORDER BY period DESC, kind LIMIT 1`,
      )
      .get(r.id) as { period: string; kind: string; status: string } | undefined;
    const revenue90 = db
      .prepare(
        `SELECT COALESCE(SUM(total),0) s FROM invoices
         WHERE org_id = ? AND issue_date >= ? AND status != 'CANCELLED'`,
      )
      .get(r.id, todayISO().replace(/(\d{4})-(\d{2})-(\d{2})/, (_m, y, mo, d) => {
        const dt = new Date(Number(y), Number(mo) - 1, Number(d));
        dt.setDate(dt.getDate() - 90);
        return dt.toISOString().slice(0, 10);
      })) as { s: number };
    const health =
      overdueInv.c > 2 || unfiled.c > 2 ? 'AT_RISK' : overdueInv.c > 0 || unfiled.c > 1 ? 'ATTENTION' : 'HEALTHY';
    return {
      ...r,
      open_tasks: openTasks.c,
      overdue_invoices: overdueInv.c,
      overdue_amount: overdueInv.s,
      unfiled_periods: unfiled.c,
      latest_filing: latestFiling ?? null,
      revenue_90d: revenue90.s,
      health,
      can_open: roleFor(auth, r.id) === 'ACCOUNTANT' || auth.memberships.some((m) => m.org_id === r.id),
    };
  });

  return json({ clients });
}
