import { guard, json } from '@/lib/api';
import { itcReconciliation } from '@/lib/gst-reports';
import { currentPeriod } from '@/lib/format';

export async function GET(req: Request) {
  const ctx = await guard(req, 'gst:view');
  if (ctx instanceof Response) return ctx;
  const period = ctx.url.searchParams.get('period') || currentPeriod();
  return json(itcReconciliation(ctx.orgId, period));
}
