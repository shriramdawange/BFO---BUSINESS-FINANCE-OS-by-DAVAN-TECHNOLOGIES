import { guard, json } from '@/lib/api';
import { accountLedger } from '@/lib/reports';

/** Ledger for one account: `?account_id=...&from=YYYY-MM-DD&to=YYYY-MM-DD`. */
export async function GET(req: Request) {
  const ctx = await guard(req, 'accounting:view');
  if (ctx instanceof Response) return ctx;
  const q = ctx.url.searchParams;
  const accountId = q.get('account_id');
  if (!accountId) return json({ error: 'account_id is required' }, 400);
  const from = q.get('from') || undefined;
  const to = q.get('to') || undefined;
  const ledger = accountLedger(ctx.orgId, accountId, from, to);
  return json(ledger);
}
