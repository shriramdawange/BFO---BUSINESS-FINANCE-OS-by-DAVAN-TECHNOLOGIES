import { guard, json } from '@/lib/api';
import { gstr3b } from '@/lib/gst-reports';
import { currentPeriod } from '@/lib/format';

export async function GET(req: Request) {
  const ctx = await guard(req, 'gst:view');
  if (ctx instanceof Response) return ctx;
  const period = ctx.url.searchParams.get('period') || currentPeriod();
  return json(gstr3b(ctx.orgId, period));
}
