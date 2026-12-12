import { db, tx } from '@/lib/db';
import { guard, json, err } from '@/lib/api';
import { accountByCode } from '@/lib/accounting';
import { round2 } from '@/lib/format';
import { writeAudit } from '@/lib/audit';

type Params = { params: Promise<{ id: string }> };

/**
 * DELETE /api/expenses/:id — controlled correction: creates the reversing
 * journal entry and marks the expense REVERSED (history is never erased).
 */
export async function DELETE(req: Request, { params }: Params) {
  const ctx = await guard(req, 'journal:create');
  if (ctx instanceof Response) return ctx;
  const { id } = await params;

  const exp = db
    .prepare('SELECT * FROM expenses WHERE id = ? AND org_id = ?')
    .get(id, ctx.orgId) as Record<string, any> | undefined;
  if (!exp) return err('Expense not found', 404);
  if (exp.status === 'REVERSED') return err('Already reversed', 409);

  const entryId = `je_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
  try {
    tx(() => {
      const expenseAcct = accountByCode(ctx.orgId, exp.category_code);
      const cashAcct = accountByCode(ctx.orgId, exp.mode === 'CASH' ? '1000' : '1010');
      // Reversal: Dr cash / Cr expense (mirror of the original posting)
      db.prepare(
        `INSERT INTO journal_entries (id, org_id, entry_date, memo, ref_type, ref_id, posted_by)
         VALUES (?, ?, ?, ?, 'EXPENSE_REVERSAL', ?, ?)`,
      ).run(entryId, ctx.orgId, exp.spent_date, `Reversal: ${exp.category_name}`, exp.id, ctx.auth.user.id);
      db.prepare(
        `INSERT INTO journal_lines (id, entry_id, account_id, debit, credit) VALUES (?, ?, ?, ?, 0)`,
      ).run(`jl_${Math.random().toString(36).slice(2, 10)}`, entryId, cashAcct.id, round2(exp.amount));
      db.prepare(
        `INSERT INTO journal_lines (id, entry_id, account_id, debit, credit) VALUES (?, ?, ?, 0, ?)`,
      ).run(`jl_${Math.random().toString(36).slice(2, 10)}`, entryId, expenseAcct.id, round2(exp.amount));
      db.prepare("UPDATE expenses SET status = 'REVERSED' WHERE id = ?").run(exp.id);
    });
  } catch (e) {
    return err(`Could not reverse expense: ${(e as Error).message}`, 500);
  }

  writeAudit({
    orgId: ctx.orgId,
    userId: ctx.auth.user.id,
    userName: ctx.auth.user.name,
    action: 'EXPENSE_REVERSED',
    entity: 'expense',
    entityId: exp.id,
    details: { category: exp.category_name, amount: exp.amount, reversal: entryId },
  });
  return json({ ok: true, reversal: entryId });
}
