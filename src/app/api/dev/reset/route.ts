import { guard, json, err } from '@/lib/api';
import { runSeed } from '@/lib/seed';
import { writeAudit } from '@/lib/audit';

/** Wipe and reseed demo data (owner only). */
export async function POST(req: Request) {
  if (process.env.NODE_ENV === 'production') return err('Demo reset is disabled in production', 404);
  const ctx = await guard(req, 'settings:manage');
  if (ctx instanceof Response) return ctx;
  if (ctx.role !== 'OWNER') return err('Only owners can reset demo data', 403);
  try {
    runSeed();
  } catch (e) {
    return err(`Reset failed: ${(e as Error).message}`, 500);
  }
  writeAudit({ orgId: ctx.orgId, userId: ctx.auth.user.id, userName: ctx.auth.user.name, action: 'DEMO_DATA_RESET', entity: 'system' });
  return json({ ok: true });
}
