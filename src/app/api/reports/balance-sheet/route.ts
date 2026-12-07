import { guard, json } from '@/lib/api';
import { balanceSheet } from '@/lib/reports';

export async function GET(req: Request) {
  const ctx = await guard(req, 'reports:view');
  if (ctx instanceof Response) return ctx;
  const asOf = ctx.url.searchParams.get('asOf') || undefined;
  return json(balanceSheet(ctx.orgId, asOf));
}
