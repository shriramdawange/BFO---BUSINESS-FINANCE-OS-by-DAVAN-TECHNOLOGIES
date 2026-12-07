import { db } from '@/lib/db';
import { guard, json } from '@/lib/api';

export async function GET(req: Request) {
  const ctx = await guard(req, 'accounting:view');
  if (ctx instanceof Response) return ctx;
  const accounts = db
    .prepare(
      `SELECT a.id, a.code, a.name, a.type, a.subtype,
              COALESCE((SELECT SUM(jl.debit - jl.credit) FROM journal_lines jl
                        JOIN journal_entries je ON je.id = jl.entry_id
                        WHERE jl.account_id = a.id), 0) AS balance
       FROM accounts a WHERE a.org_id = ? AND a.is_active = 1 ORDER BY a.code`,
    )
    .all(ctx.orgId);
  return json({ accounts });
}
