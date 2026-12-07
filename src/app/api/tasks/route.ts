import { db } from '@/lib/db';
import { guard, json, err, readJson } from '@/lib/api';
import { newId } from '@/lib/crypto';
import { writeAudit } from '@/lib/audit';

export async function GET(req: Request) {
  const ctx = await guard(req, 'console:access');
  if (ctx instanceof Response) return ctx;
  const status = ctx.url.searchParams.get('status');
  let sql = `SELECT t.*, o.name AS org_name FROM tasks t JOIN organizations o ON o.id = t.org_id
             WHERE t.org_id = ?`;
  const args: unknown[] = [ctx.orgId];
  if (status && status !== 'ALL') {
    sql += ' AND t.status = ?';
    args.push(status);
  }
  sql += ` ORDER BY CASE t.priority WHEN 'URGENT' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'MEDIUM' THEN 2 ELSE 3 END,
           CASE WHEN t.due_date IS NULL THEN 1 ELSE 0 END, t.due_date`;
  return json({ tasks: db.prepare(sql).all(...args) });
}

export async function POST(req: Request) {
  const ctx = await guard(req, 'task:manage');
  if (ctx instanceof Response) return ctx;
  const b = await readJson(req);
  if (!b.title) return err('Title is required', 422);
  const id = newId('tsk');
  db.prepare(
    `INSERT INTO tasks (id, org_id, title, description, kind, priority, status, due_date, assigned_to, created_by, client_contact)
     VALUES (?, ?, ?, ?, ?, ?, 'OPEN', ?, ?, ?, ?)`,
  ).run(
    id,
    ctx.orgId,
    String(b.title).trim().slice(0, 200),
    b.description || null,
    b.kind || 'OTHER',
    b.priority || 'MEDIUM',
    b.due_date || null,
    b.assigned_to || ctx.auth.user.id,
    ctx.auth.user.id,
    b.client_contact || null,
  );
  writeAudit({ orgId: ctx.orgId, userId: ctx.auth.user.id, userName: ctx.auth.user.name, action: 'TASK_CREATED', entity: 'task', entityId: id, details: { title: b.title } });
  return json({ id }, 201);
}
