import { db } from '@/lib/db';
import { guard, json, err, readJson } from '@/lib/api';
import { writeAudit } from '@/lib/audit';

type Params = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Params) {
  const ctx = await guard(req, 'team:manage');
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const membership = db
    .prepare('SELECT * FROM memberships WHERE id = ? AND org_id = ?')
    .get(id, ctx.orgId) as { id: string; user_id: string; role: string } | undefined;
  if (!membership) return err('Member not found', 404);
  const b = await readJson(req);
  const role = String(b.role || '');
  if (!['OWNER', 'MANAGER', 'STAFF', 'ACCOUNTANT'].includes(role)) return err('Invalid role', 422);
  if (membership.role === 'OWNER' && role !== 'OWNER' && ctx.role !== 'OWNER') {
    return err('Only owners can change owner roles', 403);
  }
  const owners = db
    .prepare("SELECT COUNT(*) c FROM memberships WHERE org_id = ? AND role = 'OWNER'")
    .get(ctx.orgId) as { c: number };
  if (membership.role === 'OWNER' && role !== 'OWNER' && owners.c <= 1) {
    return err('An organisation must keep at least one owner', 409);
  }
  db.prepare('UPDATE memberships SET role = ? WHERE id = ? AND org_id = ?').run(role, id, ctx.orgId);
  writeAudit({ orgId: ctx.orgId, userId: ctx.auth.user.id, userName: ctx.auth.user.name, action: 'MEMBER_ROLE_CHANGED', entity: 'membership', entityId: id, details: { from: membership.role, to: role } });
  return json({ ok: true });
}

export async function DELETE(req: Request, { params }: Params) {
  const ctx = await guard(req, 'team:manage');
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const membership = db
    .prepare('SELECT * FROM memberships WHERE id = ? AND org_id = ?')
    .get(id, ctx.orgId) as { id: string; user_id: string; role: string } | undefined;
  if (!membership) return err('Member not found', 404);
  if (membership.role === 'OWNER') {
    const owners = db
      .prepare("SELECT COUNT(*) c FROM memberships WHERE org_id = ? AND role = 'OWNER'")
      .get(ctx.orgId) as { c: number };
    if (owners.c <= 1) return err('Cannot remove the last owner', 409);
  }
  db.prepare('DELETE FROM memberships WHERE id = ? AND org_id = ?').run(id, ctx.orgId);
  writeAudit({ orgId: ctx.orgId, userId: ctx.auth.user.id, userName: ctx.auth.user.name, action: 'MEMBER_REMOVED', entity: 'membership', entityId: id });
  return json({ ok: true });
}
