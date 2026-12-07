import { guard, json } from '@/lib/api';
import { trialBalance } from '@/lib/reports';

export async function GET(req: Request) {
  const ctx = await guard(req, 'reports:view');
  if (ctx instanceof Response) return ctx;
  const from = ctx.url.searchParams.get('from') || undefined;
  const to = ctx.url.searchParams.get('to') || undefined;
  return json(trialBalance(ctx.orgId, from, to));
}
