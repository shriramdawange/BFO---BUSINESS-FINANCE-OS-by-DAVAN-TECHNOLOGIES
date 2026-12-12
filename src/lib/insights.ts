import { db } from './db';
import { round2, compactMoney, pct, daysBetween, todayISO, periodLabel, currentPeriod } from './format';
import { itcReconciliation } from './gst-reports';

export type Severity = 'critical' | 'warning' | 'info' | 'success';

export interface Insight {
  id: string;
  category: 'CASH' | 'SALES' | 'PURCHASES' | 'GST' | 'INVENTORY' | 'RISK' | 'GROWTH';
  severity: Severity;
  title: string;
  body: string;
  metric?: string;
  action?: string;
}

function daysAgoISO(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return todayISO(d);
}

/**
 * Rule-based financial intelligence: reads live books and produces
 * explainable insights a business owner can act on immediately.
 */
export function generateInsights(orgId: string): Insight[] {
  const out: Insight[] = [];

  // --- Receivables & overdue ---
  const overdue = db
    .prepare(
      `SELECT number, customer_name, total, amount_paid, due_date, issue_date
       FROM invoices
       WHERE org_id = ? AND status IN ('SENT','PARTIAL') AND due_date IS NOT NULL AND due_date < ?
       ORDER BY due_date`,
    )
    .all(orgId, todayISO()) as Array<{
    number: string;
    customer_name: string;
    total: number;
    amount_paid: number;
    due_date: string;
    issue_date: string;
  }>;
  const overdueAmount = round2(overdue.reduce((s, i) => s + (i.total - i.amount_paid), 0));
  if (overdue.length > 0) {
    const worst = overdue[0];
    const lateDays = daysBetween(worst.due_date, todayISO());
    out.push({
      id: 'overdue-ar',
      category: 'CASH',
      severity: overdueAmount > 100000 ? 'critical' : 'warning',
      title: `${overdue.length} invoice${overdue.length > 1 ? 's are' : ' is'} past due`,
      body: `${compactMoney(overdueAmount)} of receivables is overdue. Oldest: ${worst.number} from ${worst.customer_name}, ${lateDays} days late.`,
      metric: compactMoney(overdueAmount),
      action: 'Send payment reminders or apply late fees',
    });
  } else {
    out.push({
      id: 'ar-clean',
      category: 'CASH',
      severity: 'success',
      title: 'No overdue invoices',
      body: 'All sent invoices are within their credit terms. Receivables are healthy.',
      metric: '0 overdue',
    });
  }

  // --- DSO (Days Sales Outstanding) ---
  const ar = db
    .prepare(
      `SELECT COALESCE(SUM(total - amount_paid),0) s FROM invoices
       WHERE org_id = ? AND status IN ('SENT','PARTIAL')`,
    )
    .get(orgId) as { s: number };
  const revenue90 = db
    .prepare(
      `SELECT COALESCE(SUM(total),0) s FROM invoices
       WHERE org_id = ? AND issue_date >= ? AND status != 'CANCELLED'`,
    )
    .get(orgId, daysAgoISO(90)) as { s: number };
  if (revenue90.s > 0) {
    const dso = Math.round((ar.s / revenue90.s) * 90);
    out.push({
      id: 'dso',
      category: 'CASH',
      severity: dso > 45 ? 'warning' : 'info',
      title: `Receivables collection period: ${dso} days`,
      body: `At the current run-rate it takes ~${dso} days to convert a sale into cash. Industry comfort zone for SMEs is 30–45 days.`,
      metric: `${dso} days`,
      action: dso > 45 ? 'Tighten credit terms or offer early-payment discounts' : 'Maintain current credit policy',
    });
  }

  // --- Cash position & runway ---
  const cashRow = db
    .prepare(
      `SELECT
        COALESCE((SELECT SUM(jl.debit - jl.credit) FROM journal_lines jl
                  JOIN journal_entries je ON je.id = jl.entry_id
                  JOIN accounts a ON a.id = jl.account_id
                  WHERE je.org_id = ? AND a.code IN ('1000','1010')), 0) AS cash`,
    )
    .get(orgId) as { cash: number };
  const expense30 = db
    .prepare(
      `SELECT COALESCE(SUM(total),0) s FROM purchases
       WHERE org_id = ? AND invoice_date >= ? AND status != 'CANCELLED'`,
    )
    .get(orgId, daysAgoISO(30)) as { s: number };
  const payable = db
    .prepare(
      `SELECT COALESCE(SUM(total - amount_paid),0) s FROM purchases
       WHERE org_id = ? AND status = 'RECEIVED'`,
    )
    .get(orgId) as { s: number };
  const cash = round2(cashRow.cash);
  if (cash < 0) {
    out.push({
      id: 'cash-negative',
      category: 'CASH',
      severity: 'critical',
      title: 'Cash balance is negative',
      body: `Bank + cash stands at ${compactMoney(cash)}. Collect receivables urgently and defer non-critical spends.`,
      metric: compactMoney(cash),
      action: 'Prioritise collections and review discretionary expenses',
    });
  } else if (expense30.s > 0) {
    const runway = Math.round(cash / (expense30.s || 1));
    out.push({
      id: 'runway',
      category: 'CASH',
      severity: runway < 2 ? 'warning' : 'info',
      title: `Cash covers ~${runway} month${runway === 1 ? '' : 's'} of purchases`,
      body: `Balances are ${compactMoney(cash)} against ~${compactMoney(expense30.s)} of purchases in the last 30 days. Payables outstanding: ${compactMoney(payable.s)}.`,
      metric: `${runway} mo`,
      action: runway < 2 ? 'Accelerate receipts or arrange a credit line' : undefined,
    });
  }

  // --- Revenue momentum (month-to-date vs same days of last month) ---
  const nowD = new Date();
  const todayDay = nowD.getDate();
  const mtdFrom = `${currentPeriod()}-01`;
  const mtdTo = todayISO(nowD);
  const prevDate = new Date(nowD.getFullYear(), nowD.getMonth() - 1, 1);
  const prevPeriod = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;
  const prevDayCount = new Date(prevDate.getFullYear(), prevDate.getMonth() + 1, 0).getDate();
  const prevToDay = Math.min(todayDay, prevDayCount);
  const prevTo = `${prevPeriod}-${String(prevToDay).padStart(2, '0')}`;
  const thisMonth = db
    .prepare(
      `SELECT COALESCE(SUM(total),0) s, COUNT(*) c FROM invoices
       WHERE org_id = ? AND issue_date BETWEEN ? AND ? AND status != 'CANCELLED'`,
    )
    .get(orgId, mtdFrom, mtdTo) as { s: number; c: number };
  const lastMonth = db
    .prepare(
      `SELECT COALESCE(SUM(total),0) s, COUNT(*) c FROM invoices
       WHERE org_id = ? AND issue_date BETWEEN ? AND ? AND status != 'CANCELLED'`,
    )
    .get(orgId, `${prevPeriod}-01`, prevTo) as { s: number; c: number };
  if (lastMonth.s > 0) {
    const change = ((thisMonth.s - lastMonth.s) / lastMonth.s) * 100;
    out.push({
      id: 'revenue-momentum',
      category: 'GROWTH',
      severity: change < -20 ? 'warning' : change > 15 ? 'success' : 'info',
      title: `Revenue ${change >= 0 ? 'up' : 'down'} ${pct(Math.abs(change))} vs last month (same period)`,
      body: `${periodLabel(currentPeriod())} so far: ${compactMoney(thisMonth.s)} from ${thisMonth.c} invoices. Same point last month: ${compactMoney(lastMonth.s)} from ${lastMonth.c} invoices.`,
      metric: compactMoney(thisMonth.s),
      action: change < -20 ? 'Review pipeline — a few large follow-ups could recover the dip' : undefined,
    });
  }

  // --- Margin analysis on invoiced lines with product cost ---
  const marginRows = db
    .prepare(
      `SELECT p.name, p.purchase_price,
              SUM(ii.line_net) revenue,
              SUM(ii.qty) qty
       FROM invoice_items ii
       JOIN invoices iv ON iv.id = ii.invoice_id AND iv.org_id = ? AND iv.status != 'CANCELLED'
       JOIN products p ON p.id = ii.product_id
       WHERE ii.product_id IS NOT NULL AND iv.issue_date >= ?
       GROUP BY p.id
       HAVING revenue > 0`,
    )
    .all(orgId, daysAgoISO(90)) as Array<{
    name: string;
    purchase_price: number;
    revenue: number;
    qty: number;
  }>;
  if (marginRows.length >= 3) {
    const withMargin = marginRows.map((r) => {
      const cost = r.purchase_price * r.qty;
      return { ...r, margin: r.revenue > 0 ? ((r.revenue - cost) / r.revenue) * 100 : 0, profit: r.revenue - cost };
    });
    withMargin.sort((a, b) => a.margin - b.margin);
    const worst = withMargin[0];
    const best = withMargin[withMargin.length - 1];
    if (worst.margin < 10) {
      out.push({
        id: 'margin-low',
        category: 'SALES',
        severity: 'warning',
        title: `Thin margin on “${worst.name}”`,
        body: `Gross margin is only ${pct(worst.margin)} over the last 90 days (${compactMoney(worst.profit)} profit). Consider a price revision or a better purchase rate.`,
        metric: pct(worst.margin),
        action: 'Review pricing for this SKU',
      });
    }
    out.push({
      id: 'margin-best',
      category: 'SALES',
      severity: 'info',
      title: `Best margin: “${best.name}” at ${pct(best.margin)}`,
      body: `This SKU generated ${compactMoney(best.profit)} of gross profit in the last 90 days. Push it harder in upsells and combos.`,
      metric: pct(best.margin),
      action: 'Feature this product in promotions',
    });
  }

  // --- Low stock ---
  const lowStock = db
    .prepare(
      `SELECT p.name, p.sku, p.reorder_level,
              COALESCE(SUM(il.qty), 0) qty
       FROM products p
       LEFT JOIN inventory_levels il ON il.product_id = p.id
       WHERE p.org_id = ? AND p.status = 'ACTIVE' AND p.reorder_level > 0
       GROUP BY p.id
       HAVING qty <= p.reorder_level
       ORDER BY qty`,
    )
    .all(orgId) as Array<{ name: string; sku: string; reorder_level: number; qty: number }>;
  if (lowStock.length > 0) {
    out.push({
      id: 'low-stock',
      category: 'INVENTORY',
      severity: lowStock.some((p) => p.qty <= 0) ? 'critical' : 'warning',
      title: `${lowStock.length} product${lowStock.length > 1 ? 's' : ''} at or below reorder level`,
      body: `Reorder soon: ${lowStock.slice(0, 4).map((p) => `${p.name} (${Math.round(p.qty)})`).join(', ')}${lowStock.length > 4 ? '…' : ''}.`,
      metric: `${lowStock.length} SKUs`,
      action: 'Raise purchase orders before you lose sales',
    });
  }

  // --- GST position ---
  const period = currentPeriod();
  const gstOut = db
    .prepare(
      `SELECT COALESCE(SUM(tax_total),0) s FROM invoices
       WHERE org_id = ? AND substr(issue_date,1,7) = ? AND status IN ('SENT','PAID','PARTIAL')`,
    )
    .get(orgId, period) as { s: number };
  const gstIn = db
    .prepare(
      `SELECT COALESCE(SUM(tax_total),0) s FROM purchases
       WHERE org_id = ? AND substr(invoice_date,1,7) = ? AND status != 'CANCELLED'`,
    )
    .get(orgId, period) as { s: number };
  const netGst = round2(gstOut.s - gstIn.s);
  out.push({
    id: 'gst-position',
    category: 'GST',
    severity: netGst > 50000 ? 'warning' : 'info',
    title: netGst > 0 ? `Net GST payable this month: ${compactMoney(netGst)}` : `Input credit exceeds output tax by ${compactMoney(Math.abs(netGst))}`,
    body: `Output tax ${compactMoney(gstOut.s)} minus purchase tax recorded in books ${compactMoney(gstIn.s)} (eligibility not verified). File GSTR-1 by the 11th and GSTR-3B by the 20th to avoid late fees.`,
    metric: compactMoney(netGst),
    action: 'Open GST & Compliance to review the return',
  });

  // --- ITC mismatch signal ---
  try {
    const itc = itcReconciliation(orgId, period);
    if (itc.mismatched.count + itc.onlyBooks.count + itc.only2b.count > 0) {
      out.push({
        id: 'itc-risk',
        category: 'GST',
        severity: itc.onlyBooks.count > 0 ? 'critical' : 'warning',
        title: `ITC reconciliation: ${100 - itc.score}% invoices need attention`,
        body: `${itc.mismatched.count} amount mismatches, ${itc.onlyBooks.count} in books but not in GSTR-2B, ${itc.only2b.count} in 2B but not booked. Potential credit at risk: ${compactMoney(itc.totalItcBooks - itc.totalItc2b)} differential.`,
        metric: `${itc.score}% matched`,
        action: 'Resolve mismatches with suppliers before filing',
      });
    } else {
      out.push({
        id: 'itc-clean',
        category: 'GST',
        severity: 'success',
        title: 'ITC reconciliation is clean',
        body: 'Recorded purchase invoice amounts match the imported GSTR-2B records for this month. This match does not establish statutory ITC eligibility.',
        metric: '100% matched',
      });
    }
  } catch {
    /* gst-reports unavailable */
  }

  // --- Concentration risk ---
  const byCustomer = db
    .prepare(
      `SELECT customer_name, SUM(total) s FROM invoices
       WHERE org_id = ? AND issue_date >= ? AND status != 'CANCELLED'
       GROUP BY customer_name ORDER BY s DESC LIMIT 5`,
    )
    .all(orgId, daysAgoISO(90)) as Array<{ customer_name: string; s: number }>;
  const totalRev = byCustomer.reduce((s, r) => s + r.s, 0);
  if (byCustomer.length > 0 && totalRev > 0) {
    const share = (byCustomer[0].s / totalRev) * 100;
    if (share > 50) {
      out.push({
        id: 'concentration',
        category: 'RISK',
        severity: 'warning',
        title: `Revenue concentration: ${pct(share)} from one customer`,
        body: `${byCustomer[0].customer_name} accounts for ${compactMoney(byCustomer[0].s)} of the last 90 days' billing. A single delayed payer could strain cash flow.`,
        metric: pct(share),
        action: 'Diversify the customer base',
      });
    }
  }

  // --- Anomaly: unusually large invoice ---
  const amounts = (
    db
      .prepare(
        `SELECT total FROM invoices WHERE org_id = ? AND issue_date >= ? AND status != 'CANCELLED'`,
      )
      .all(orgId, daysAgoISO(180)) as Array<{ total: number }>
  ).map((r) => r.total);
  if (amounts.length >= 6) {
    const mean = amounts.reduce((s, a) => s + a, 0) / amounts.length;
    const sd = Math.sqrt(amounts.reduce((s, a) => s + (a - mean) ** 2, 0) / amounts.length);
    const biggest = Math.max(...amounts);
    if (sd > 0 && biggest > mean + 2.5 * sd) {
      out.push({
        id: 'anomaly',
        category: 'RISK',
        severity: 'info',
        title: 'Unusually large invoice detected',
        body: `One invoice of ${compactMoney(biggest)} is well above your 6-month average of ${compactMoney(mean)}. Verify it was intentional and GST was charged correctly.`,
        metric: compactMoney(biggest),
        action: 'Review the invoice',
      });
    }
  }

  // --- Purchase price drift ---
  const priceDrift = db
    .prepare(
      `SELECT p.name,
              AVG(CASE WHEN pv.rn = 1 THEN pv.unit_price END) recent,
              AVG(CASE WHEN pv.rn = 2 THEN pv.unit_price END) older
       FROM (
         SELECT pi.description, pi.unit_price, pi.product_id,
                ROW_NUMBER() OVER (PARTITION BY COALESCE(pi.product_id, pi.description) ORDER BY p2.invoice_date DESC) rn
         FROM purchase_items pi JOIN purchases p2 ON p2.id = pi.purchase_id
         WHERE p2.org_id = ? AND p2.invoice_date >= ?
       ) pv
       JOIN products p ON p.id = pv.product_id
       WHERE pv.rn <= 2
       GROUP BY p.id
       HAVING recent IS NOT NULL AND older IS NOT NULL AND older > 0
       LIMIT 20`,
    )
    .all(orgId, daysAgoISO(120)) as Array<{ name: string; recent: number; older: number }>;
  const drift = priceDrift
    .map((r) => ({ ...r, change: ((r.recent - r.older) / r.older) * 100 }))
    .filter((r) => Math.abs(r.change) >= 8)
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change))[0];
  if (drift) {
    out.push({
      id: 'price-drift',
      category: 'PURCHASES',
      severity: drift.change > 0 ? 'warning' : 'success',
      title: `Purchase price ${drift.change > 0 ? 'up' : 'down'} ${pct(Math.abs(drift.change))} — “${drift.name}”`,
      body: `Recent purchase rate ${compactMoney(drift.recent)} vs earlier ${compactMoney(drift.older)}. ${drift.change > 0 ? 'Margins will compress unless sale prices follow.' : 'Consider passing the saving to customers to win volume.'}`,
      metric: pct(Math.abs(drift.change)),
      action: 'Check supplier pricing and adjust sale price',
    });
  }

  const order: Record<Severity, number> = { critical: 0, warning: 1, info: 2, success: 3 };
  return out.sort((a, b) => order[a.severity] - order[b.severity]);
}

/** Suggested automations the platform can run for the user. */
export function automationSuggestions(orgId: string): Array<{ id: string; title: string; body: string; enabled: boolean }> {
  const overdueCount = (
    db
      .prepare(
        `SELECT COUNT(*) c FROM invoices WHERE org_id = ? AND status IN ('SENT','PARTIAL') AND due_date < ?`,
      )
      .get(orgId, todayISO()) as { c: number }
  ).c;
  const lowStockCount = (
    db
      .prepare(
        `SELECT COUNT(*) c FROM (SELECT p.id FROM products p
          LEFT JOIN inventory_levels il ON il.product_id = p.id
          WHERE p.org_id = ? AND p.reorder_level > 0
          GROUP BY p.id HAVING COALESCE(SUM(il.qty),0) <= p.reorder_level)`,
      )
      .get(orgId) as { c: number }
  ).c;

  return [
    {
      id: 'auto-reminders',
      title: 'Auto payment reminders',
      body: overdueCount
        ? `Email/SMS reminders for ${overdueCount} overdue invoices, 3 days before and after due date.`
        : 'Send polite nudges when invoices get close to their due date.',
      enabled: overdueCount > 0,
    },
    {
      id: 'auto-reorder',
      title: 'Reorder alerts',
      body: lowStockCount
        ? `Notify purchasing when ${lowStockCount} SKUs hit reorder level, with suggested order quantities.`
        : 'Watch stock levels and alert before you run out.',
      enabled: lowStockCount > 0,
    },
    {
      id: 'auto-gst-reminder',
      title: 'GST filing calendar',
      body: 'Remind on the 5th (GSTR-1 prep), 11th (GSTR-1 due) and 20th (GSTR-3B due) every month.',
      enabled: true,
    },
    {
      id: 'auto-reconcile',
      title: 'Daily ITC reconciliation',
      body: 'Match new supplier invoices against GSTR-2B the day they are uploaded and flag mismatches early.',
      enabled: true,
    },
  ];
}
