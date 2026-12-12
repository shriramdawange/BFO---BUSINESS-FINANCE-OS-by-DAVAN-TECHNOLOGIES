import { db } from '@/lib/db';
import { checkWarehouseLimit } from '@/lib/plans';
import { guard, json, err, readJson } from '@/lib/api';
import { newId } from '@/lib/crypto';

export async function GET(req: Request) {
  const ctx = await guard(req, 'inventory:manage');
  if (ctx instanceof Response) return ctx;
  return json({ warehouses: db.prepare('SELECT * FROM warehouses WHERE org_id = ? ORDER BY is_default DESC, name').all(ctx.orgId) });
}

export async function POST(req: Request) {
  const ctx = await guard(req, 'inventory:manage');
  if (ctx instanceof Response) return ctx;
  const b = await readJson(req);
  if (!b.name) return err('Warehouse name is required', 422);
  const limitErr = checkWarehouseLimit(ctx.orgId);
  if (limitErr) return err(limitErr, 402, { code: 'PLAN_LIMIT' });
  const id = newId('wh');
  db.prepare('INSERT INTO warehouses (id, org_id, name, location, is_default) VALUES (?, ?, ?, ?, 0)').run(
    id,
    ctx.orgId,
    String(b.name).trim(),
    b.location || null,
  );
  return json({ id }, 201);
}
