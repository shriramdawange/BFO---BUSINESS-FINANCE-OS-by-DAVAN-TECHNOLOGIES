import { db } from '@/lib/db';
import { guard, json, err, readJson } from '@/lib/api';
import { writeAudit } from '@/lib/audit';

type Params = { params: Promise<{ id: string }> };

const STATUSES = ['OPEN', 'IN_PROGRESS', 'BLOCKED', 'DONE'];

export async function PATCH(req: Request, { params }: Params) {
  const ctx = await guard(req, 'task:manage');
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const task = db.prepare('SELECT * FROM tasks WHERE id = ? AND org_id = ?').get(id, ctx.orgId) as
    | Record<string, any>
    | undefined;
  if (!task) return err('Task not found', 404);
  const b = await readJson(req);
  if (b.status && !STATUSES.includes(String(b.status))) return err('Invalid status', 422);

  db.prepare(
    `UPDATE tasks SET title = COALESCE(?, title), description = COALESCE(?, description),
      kind = COALESCE(?, kind), priority = COALESCE(?, priority), status = COALESCE(?, status),
      due_date = COALESCE(?, due_date), assigned_to = COALESCE(?, assigned_to),
      updated_at = datetime('now')
     WHERE id = ? AND org_id = ?`,
  ).run(
    b.title ?? null,
    b.description ?? null,
    b.kind ?? null,
    b.priority ?? null,
    b.status ?? null,
    b.due_date ?? null,
    b.assigned_to ?? null,
    id,
    ctx.orgId,
  );
  if (b.status && b.status !== task.status) {
    writeAudit({ orgId: ctx.orgId, userId: ctx.auth.user.id, userName: ctx.auth.user.name, action: 'TASK_STATUS_CHANGED', entity: 'task', entityId: id, details: { from: task.status, to: b.status } });
  }
  return json({ ok: true });
}

export async function DELETE(req: Request, { params }: Params) {
  const ctx = await guard(req, 'task:manage');
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const task = db.prepare('SELECT id, title FROM tasks WHERE id = ? AND org_id = ?').get(id, ctx.orgId) as
    | { id: string; title: string }
    | undefined;
  if (!task) return err('Task not found', 404);
  db.prepare('DELETE FROM tasks WHERE id = ? AND org_id = ?').run(id, ctx.orgId);
  writeAudit({ orgId: ctx.orgId, userId: ctx.auth.user.id, userName: ctx.auth.user.name, action: 'TASK_DELETED', entity: 'task', entityId: id, details: { title: task.title } });
  return json({ ok: true });
}
