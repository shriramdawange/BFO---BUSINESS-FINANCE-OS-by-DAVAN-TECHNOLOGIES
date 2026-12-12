import { guard, json, err, readJson } from '@/lib/api';
import { listFilings, upsertFiling, gstr1, gstr3b } from '@/lib/gst-reports';
import { writeAudit } from '@/lib/audit';

export async function GET(req: Request) {
  const ctx = await guard(req, 'gst:view');
  if (ctx instanceof Response) return ctx;
  return json({ filings: listFilings(ctx.orgId) });
}

export async function POST(req: Request) {
  const ctx = await guard(req, 'gst:file');
  if (ctx instanceof Response) return ctx;
  const b = await readJson(req);
  const period = String(b.period || '');
  const kind = b.kind === 'GSTR3B' ? 'GSTR3B' : 'GSTR1';
  if (!/^\d{4}-\d{2}$/.test(period)) return err('period must be YYYY-MM', 422);
  const action = b.action === 'file' ? 'file' : 'ready';
  const summary = kind === 'GSTR1' ? gstr1(ctx.orgId, period) : gstr3b(ctx.orgId, period);
  upsertFiling(ctx.orgId, period, kind, action === 'file' ? 'FILED' : 'READY', summary, ctx.auth.user.id);
  writeAudit({
    orgId: ctx.orgId,
    userId: ctx.auth.user.id,
    userName: ctx.auth.user.name,
    action: action === 'file' ? 'GST_RETURN_MANUALLY_CONFIRMED' : 'GST_RETURN_MARKED_READY',
    entity: 'gst_filing',
    details: { period, kind },
  });
  return json({
    ok: true,
    status: action === 'file' ? 'FILED' : 'READY',
    confirmationOnly: action === 'file',
    notice: action === 'file'
      ? 'Manual confirmation recorded only. DAVAN did not submit this return to the GST portal or an authorised GSP.'
      : 'Return summary marked ready for review. No GST portal submission was made.',
  });
}
