import { db } from './db';
import { round2, periodBounds } from './format';

export interface TBLine {
  account_id: string;
  code: string;
  name: string;
  type: string;
  debit: number;
  credit: number;
  balance: number;
}

export interface TrialBalance {
  lines: TBLine[];
  totalDebit: number;
  totalCredit: number;
  balanced: boolean;
}

function bounds(from?: string, to?: string): { from: string; to: string } {
  if (from && to) return { from, to };
  // default: everything (books are seeded from inception)
  return { from: '2000-01-01', to: '2999-12-31' };
}

export function trialBalance(orgId: string, from?: string, to?: string): TrialBalance {
  const b = bounds(from, to);
  const rows = db
    .prepare(
      `SELECT a.id AS account_id, a.code, a.name, a.type,
              COALESCE(SUM(jl.debit), 0)  AS debit,
              COALESCE(SUM(jl.credit), 0) AS credit
       FROM accounts a
       LEFT JOIN journal_lines jl ON jl.account_id = a.id
       LEFT JOIN journal_entries je ON je.id = jl.entry_id AND je.entry_date BETWEEN ? AND ?
       WHERE a.org_id = ? AND a.is_active = 1
       GROUP BY a.id
       ORDER BY a.code`,
    )
    .all(b.from, b.to, orgId) as TBLine[];
  // Fix: the join condition above filters je but SUM happens over joined rows —
  // recompute properly with a clean query to avoid double counting.
  const clean = db
    .prepare(
      `SELECT a.id AS account_id, a.code, a.name, a.type,
              COALESCE((SELECT SUM(jl.debit) FROM journal_lines jl
                        JOIN journal_entries je ON je.id = jl.entry_id
                        WHERE jl.account_id = a.id AND je.entry_date BETWEEN ? AND ?), 0) AS debit,
              COALESCE((SELECT SUM(jl.credit) FROM journal_lines jl
                        JOIN journal_entries je ON je.id = jl.entry_id
                        WHERE jl.account_id = a.id AND je.entry_date BETWEEN ? AND ?), 0) AS credit
       FROM accounts a
       WHERE a.org_id = ? AND a.is_active = 1
       ORDER BY a.code`,
    )
    .all(b.from, b.to, b.from, b.to, orgId) as Array<{
    account_id: string;
    code: string;
    name: string;
    type: string;
    debit: number;
    credit: number;
  }>;
  void rows;
  const lines: TBLine[] = clean.map((r) => ({
    ...r,
    debit: round2(r.debit),
    credit: round2(r.credit),
    balance: round2(r.debit - r.credit),
  }));
  const totalDebit = round2(lines.reduce((s, l) => s + l.debit, 0));
  const totalCredit = round2(lines.reduce((s, l) => s + l.credit, 0));
  return {
    lines,
    totalDebit,
    totalCredit,
    balanced: Math.abs(totalDebit - totalCredit) < 0.01,
  };
}

export interface PnL {
  income: Array<{ code: string; name: string; amount: number }>;
  expense: Array<{ code: string; name: string; amount: number }>;
  totalIncome: number;
  totalExpense: number;
  netProfit: number;
}

export function profitAndLoss(orgId: string, from?: string, to?: string): PnL {
  const b = bounds(from, to);
  const rows = db
    .prepare(
      `SELECT a.code, a.name, a.type,
              COALESCE((SELECT SUM(jl.credit - jl.debit) FROM journal_lines jl
                        JOIN journal_entries je ON je.id = jl.entry_id
                        WHERE jl.account_id = a.id AND je.entry_date BETWEEN ? AND ?), 0) AS amount
       FROM accounts a
       WHERE a.org_id = ? AND a.type IN ('INCOME','EXPENSE') AND a.is_active = 1
       ORDER BY a.code`,
    )
    .all(b.from, b.to, orgId) as Array<{ code: string; name: string; type: string; amount: number }>;
  const income = rows.filter((r) => r.type === 'INCOME').map((r) => ({ code: r.code, name: r.name, amount: round2(r.amount) }));
  const expense = rows
    .filter((r) => r.type === 'EXPENSE')
    .map((r) => ({ code: r.code, name: r.name, amount: round2(Math.abs(r.amount)) }));
  const totalIncome = round2(income.reduce((s, r) => s + r.amount, 0));
  const totalExpense = round2(expense.reduce((s, r) => s + r.amount, 0));
  return { income, expense, totalIncome, totalExpense, netProfit: round2(totalIncome - totalExpense) };
}

export interface BSRow {
  code: string;
  name: string;
  amount: number;
}
export interface BalanceSheet {
  assets: BSRow[];
  liabilities: BSRow[];
  equity: BSRow[];
  totalAssets: number;
  totalLiabilities: number;
  totalEquity: number;
  balanced: boolean;
}

export function balanceSheet(orgId: string, asOf?: string): BalanceSheet {
  const to = asOf || '2999-12-31';
  const rows = db
    .prepare(
      `SELECT a.code, a.name, a.type,
              COALESCE((SELECT SUM(jl.debit - jl.credit) FROM journal_lines jl
                        JOIN journal_entries je ON je.id = jl.entry_id
                        WHERE jl.account_id = a.id AND je.entry_date <= ?), 0) AS amount
       FROM accounts a
       WHERE a.org_id = ? AND a.type IN ('ASSET','LIABILITY','EQUITY') AND a.is_active = 1
       ORDER BY a.code`,
    )
    .all(to, orgId) as Array<{ code: string; name: string; type: string; amount: number }>;

  // Profit for the period (all income/expense up to asOf) sits in equity.
  const pl = profitAndLoss(orgId, undefined, to);
  const assets = rows.filter((r) => r.type === 'ASSET').map((r) => ({ code: r.code, name: r.name, amount: round2(r.amount) }));
  const liabilities = rows.filter((r) => r.type === 'LIABILITY').map((r) => ({ code: r.code, name: r.name, amount: round2(-r.amount) }));
  const equity = rows.filter((r) => r.type === 'EQUITY').map((r) => ({ code: r.code, name: r.name, amount: round2(-r.amount) }));
  if (Math.abs(pl.netProfit) > 0.009) {
    equity.push({ code: '3900', name: 'Profit for the period', amount: round2(pl.netProfit) });
  }
  const totalAssets = round2(assets.reduce((s, r) => s + r.amount, 0));
  const totalLiabilities = round2(liabilities.reduce((s, r) => s + r.amount, 0));
  const totalEquity = round2(equity.reduce((s, r) => s + r.amount, 0));
  return {
    assets,
    liabilities,
    equity,
    totalAssets,
    totalLiabilities,
    totalEquity,
    balanced: Math.abs(totalAssets - (totalLiabilities + totalEquity)) < 0.05,
  };
}

export interface LedgerRow {
  date: string;
  memo: string;
  ref_type: string | null;
  ref_id: string | null;
  debit: number;
  credit: number;
  balance: number;
  entry_id: string;
}

export function accountLedger(orgId: string, accountId: string, from?: string, to?: string): LedgerRow[] {
  const b = bounds(from, to);
  const rows = db
    .prepare(
      `SELECT je.entry_id, je.entry_date AS date, je.memo, je.ref_type, je.ref_id,
              jl.debit, jl.credit
       FROM journal_lines jl
       JOIN journal_entries je ON je.id = jl.entry_id
       WHERE jl.account_id = ? AND je.org_id = ? AND je.entry_date BETWEEN ? AND ?
       ORDER BY je.entry_date, je.rowid`,
    )
    .all(accountId, orgId, b.from, b.to) as LedgerRow[];
  let running = 0;
  return rows.map((r) => {
    running = round2(running + r.debit - r.credit);
    return { ...r, debit: round2(r.debit), credit: round2(r.credit), balance: running };
  });
}

export interface JournalEntryFull {
  id: string;
  entry_date: string;
  memo: string;
  ref_type: string | null;
  ref_id: string | null;
  posted_by: string | null;
  created_at: string;
  lines: Array<{
    account_id: string;
    code: string;
    name: string;
    debit: number;
    credit: number;
  }>;
  total_debit: number;
}

export function listJournal(orgId: string, opts: { from?: string; to?: string; limit?: number } = {}): JournalEntryFull[] {
  const b = bounds(opts.from, opts.to);
  const entries = db
    .prepare(
      `SELECT * FROM journal_entries
       WHERE org_id = ? AND entry_date BETWEEN ? AND ?
       ORDER BY entry_date DESC, rowid DESC LIMIT ?`,
    )
    .all(orgId, b.from, b.to, opts.limit ?? 200) as Array<{
    id: string;
    entry_date: string;
    memo: string;
    ref_type: string | null;
    ref_id: string | null;
    posted_by: string | null;
    created_at: string;
  }>;
  const lineStmt = db.prepare(
    `SELECT jl.account_id, a.code, a.name, jl.debit, jl.credit
     FROM journal_lines jl JOIN accounts a ON a.id = jl.account_id
     WHERE jl.entry_id = ? ORDER BY a.code`,
  );
  return entries.map((e) => {
    const lines = lineStmt.all(e.id) as JournalEntryFull['lines'];
    return {
      ...e,
      lines: lines.map((l) => ({ ...l, debit: round2(l.debit), credit: round2(l.credit) })),
      total_debit: round2(lines.reduce((s, l) => s + l.debit, 0)),
    };
  });
}

/** Monthly revenue & expense series for dashboards (last N months). */
export function monthlySeries(orgId: string, months = 6): Array<{
  label: string;
  period: string;
  revenue: number;
  expense: number;
  invoices: number;
}> {
  const out: Array<{ label: string; period: string; revenue: number; expense: number; invoices: number }> = [];
  const now = new Date();
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const period = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const b = periodBounds(period);
    const revenue = (
      db
        .prepare(
          `SELECT COALESCE(SUM(total), 0) s FROM invoices
           WHERE org_id = ? AND issue_date BETWEEN ? AND ? AND status != 'CANCELLED'`,
        )
        .get(orgId, b.from, b.to) as { s: number }
    ).s;
    const expense = (
      db
        .prepare(
          `SELECT COALESCE(SUM(total), 0) s FROM purchases
           WHERE org_id = ? AND invoice_date BETWEEN ? AND ? AND status != 'CANCELLED'`,
        )
        .get(orgId, b.from, b.to) as { s: number }
    ).s;
    const invoices = (
      db
        .prepare(
          `SELECT COUNT(*) c FROM invoices WHERE org_id = ? AND issue_date BETWEEN ? AND ? AND status != 'CANCELLED'`,
        )
        .get(orgId, b.from, b.to) as { c: number }
    ).c;
    out.push({
      label: d.toLocaleDateString('en-IN', { month: 'short' }),
      period,
      revenue: round2(revenue),
      expense: round2(expense),
      invoices,
    });
  }
  return out;
}
