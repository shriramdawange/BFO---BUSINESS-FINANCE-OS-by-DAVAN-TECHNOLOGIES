import { db } from '@/lib/db';
import { checkStaffSeat } from '@/lib/plans';
import { guard, json, err, readJson } from '@/lib/api';
import { newId, hashPassword } from '@/lib/crypto';
import { ROLE_LABELS } from '@/lib/rbac';
import { writeAudit } from '@/lib/audit';

export async function GET(req: Request) {
  const ctx = await guard(req, 'team:manage');
  if (ctx instanceof Response) return ctx;
  const members = db
    .prepare(
      `SELECT m.id, m.role, m.created_at, u.id AS user_id, u.name, u.email, u.title, u.type
       FROM memberships m JOIN users u ON u.id = m.user_id
       WHERE m.org_id = ? ORDER BY CASE m.role WHEN 'OWNER' THEN 0 WHEN 'MANAGER' THEN 1 WHEN 'STAFF' THEN 2 ELSE 3 END, u.name`,
    )
    .all(ctx.orgId);
  return json({ members, roleLabels: ROLE_LABELS });
}

/** Invite a teammate (creates user if needed) with a generated password. */
export async function POST(req: Request) {
  const ctx = await guard(req, 'team:manage');
  if (ctx instanceof Response) return ctx;
  const b = await readJson(req);
  const email = String(b.email || '').trim().toLowerCase();
  let name = String(b.name || '').trim();
  const role = String(b.role || 'STAFF');
  if (!email) return err('Email is required', 422);
  if (!name) name = email.split('@')[0].replace(/[._-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  if (!['OWNER', 'MANAGER', 'STAFF', 'ACCOUNTANT'].includes(role)) return err('Invalid role', 422);
  if (role === 'OWNER' && ctx.role !== 'OWNER') return err('Only owners can invite owners', 403);

  let user = db.prepare('SELECT id, name FROM users WHERE lower(email) = ?').get(email) as
    | { id: string; name: string }
    | undefined;
  const tempPassword = b.password ? String(b.password) : `bfo-${Math.random().toString(36).slice(2, 8)}`;
  if (!user) {
    if (b.password && String(b.password).length < 6) return err('Password must be at least 6 characters', 422);
    const userId = newId('usr');
    db.prepare('INSERT INTO users (id, name, email, password_hash, type) VALUES (?, ?, ?, ?, ?)').run(
      userId,
      name,
      email,
      hashPassword(tempPassword),
      role === 'ACCOUNTANT' ? 'PROFESSIONAL' : 'BUSINESS',
    );
    user = { id: userId, name };
  }
  const dup = db
    .prepare('SELECT id FROM memberships WHERE user_id = ? AND org_id = ?')
    .get(user.id, ctx.orgId);
  if (dup) return err('This person is already a member', 409);

  const seatErr = checkStaffSeat(ctx.orgId);
  if (seatErr) return err(seatErr, 402, { code: 'PLAN_LIMIT' });

  const membershipId = newId('mem');
  db.prepare('INSERT INTO memberships (id, user_id, org_id, role) VALUES (?, ?, ?, ?)').run(
    membershipId,
    user.id,
    ctx.orgId,
    role,
  );
  writeAudit({ orgId: ctx.orgId, userId: ctx.auth.user.id, userName: ctx.auth.user.name, action: 'MEMBER_INVITED', entity: 'membership', entityId: membershipId, details: { email, role } });
  return json({ id: membershipId, tempPassword: b.password ? null : tempPassword, email }, 201);
}
