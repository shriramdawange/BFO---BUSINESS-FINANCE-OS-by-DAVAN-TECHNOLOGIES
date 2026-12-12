import { db, tx } from '@/lib/db';
import { guard, json, err, readJson } from '@/lib/api';
import { newId } from '@/lib/crypto';
import { ensureAccounts, accountByCode } from '@/lib/accounting';
import { round2, todayISO } from '@/lib/format';
import { writeAudit } from '@/lib/audit';
import { EXPENSE_CATEGORIES } from '@/lib/expenses';

export const runtime = 'nodejs';

/** GET /api/expenses?month=YYYY-MM — list + category totals for the month. */
export async function GET(req: Request) {
  const ctx = await guard(req, 'accounting:view');
  if (ctx instanceof Response) return ctx;
  const month = ctx.url.searchParams.get('month') || todayISO().slice(0, 7);

  const rows = db
    .prepare(
      `SELECT * FROM expenses WHERE org_id = ? AND substr(spent_date,1,7) = ?
       ORDER BY spent_date DESC, rowid DESC LIMIT 300`,
    )
    .all(ctx.orgId, month) as Array<Record<string, unknown>>;

  const totals = db
    .prepare(
      `SELECT category_code, category_name, COALESCE(SUM(amount),0) total FROM expenses
       WHERE org_id = ? AND substr(spent_date,1,7) = ? AND status = 'POSTED'
       GROUP BY category_code, category_name ORDER BY total DESC`,
    )
    .all(ctx.orgId, month) as Array<{ category_code: string; category_name: string; total: number }>;

  const posted = db
    .prepare(
      `SELECT COALESCE(SUM(amount),0) total, COUNT(*) c FROM expenses
       WHERE org_id = ? AND substr(spent_date,1,7) = ? AND status = 'POSTED'`,
    )
    .get(ctx.orgId, month) as { total: number; c: number };

  return json({
    month,
    expenses: rows,
    totals: totals.map((t) => ({ ...t, total: round2(t.total) })),
    total: round2(posted.total),
    count: posted.c,
    categories: EXPENSE_CATEGORIES,
  });
}

/**
 * POST /api/expenses — record a business expense.
 * Posts Dr expense account / Cr Cash or Bank in the same transaction
 * (double-entry, flows into P&L and day summaries automatically).
 */
export async function POST(req: Request) {
  const ctx = await guard(req, 'journal:create');
  if (ctx instanceof Response) return ctx;
  const b = await readJson(req);

  const category = EXPENSE_CATEGORIES.find((c) => c.code === String(b.category_code || ''));
  if (!category) return err('Choose an expense category', 422);
  const amount = Number(b.amount);
  if (!Number.isFinite(amount) || amount <= 0) return err('Enter a valid amount', 422);
  const spentDate = String(b.spent_date || todayISO());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(spentDate)) return err('Invalid date', 422);
  const mode = ['CASH', 'BANK', 'UPI'].includes(String(b.mode || '').toUpperCase())
    ? String(b.mode).toUpperCase()
    : 'CASH';
  const payee = String(b.payee || '').trim().slice(0, 120) || null;
  const note = String(b.note || '').trim().slice(0, 300) || null;

  ensureAccounts(ctx.orgId);
  const expenseAcct = accountByCode(ctx.orgId, category.code);
  const cashAcct = accountByCode(ctx.orgId, mode === 'CASH' ? '1000' : '1010');
  const expenseId = newId('exp');
  const entryId = `je_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
  const memo = `${category.name}${payee ? ` — ${payee}` : ''}`;

  try {
    tx(() => {
      db.prepare(
        `INSERT INTO journal_entries (id, org_id, entry_date, memo, ref_type, ref_id, posted_by)
         VALUES (?, ?, ?, ?, 'EXPENSE', ?, ?)`,
      ).run(entryId, ctx.orgId, spentDate, memo.slice(0, 300), expenseId, ctx.auth.user.id);
      db.prepare(
        `INSERT INTO journal_lines (id, entry_id, account_id, debit, credit) VALUES (?, ?, ?, ?, 0)`,
      ).run(`jl_${Math.random().toString(36).slice(2, 10)}`, entryId, expenseAcct.id, round2(amount));
      db.prepare(
        `INSERT INTO journal_lines (id, entry_id, account_id, debit, credit) VALUES (?, ?, ?, 0, ?)`,
      ).run(`jl_${Math.random().toString(36).slice(2, 10)}`, entryId, cashAcct.id, round2(amount));
      db.prepare(
        `INSERT INTO expenses (id, org_id, spent_date, category_code, category_name, amount, mode, payee, note, journal_entry_id, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        expenseId,
        ctx.orgId,
        spentDate,
        category.code,
        category.name,
        round2(amount),
        mode,
        payee,
        note,
        entryId,
        ctx.auth.user.id,
      );
    });
  } catch (e) {
    return err(`Could not record expense: ${(e as Error).message}`, 500);
  }

  writeAudit({
    orgId: ctx.orgId,
    userId: ctx.auth.user.id,
    userName: ctx.auth.user.name,
    action: 'EXPENSE_RECORDED',
    entity: 'expense',
    entityId: expenseId,
    details: { category: category.name, amount: round2(amount), mode },
  });
  return json({ id: expenseId, entryId }, 201);
}
