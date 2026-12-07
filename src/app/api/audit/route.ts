import { guard, json } from '@/lib/api';
import { listAudit } from '@/lib/audit';

export async function GET(req: Request) {
  const ctx = await guard(req, 'audit:view');
  if (ctx instanceof Response) return ctx;
  const limit = Math.min(Number(ctx.url.searchParams.get('limit')) || 200, 500);
  return json({ entries: listAudit(ctx.orgId, limit) });
}
