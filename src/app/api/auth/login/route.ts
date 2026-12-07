import { db } from '@/lib/db';
import { verifyPassword, newId } from '@/lib/crypto';
import { createSession } from '@/lib/auth';
import { ensureSeeded } from '@/lib/bootstrap';
import { json, err, readJson, requireFields, assertSameOrigin } from '@/lib/api';
import { writeAudit } from '@/lib/audit';

export async function POST(req: Request) {
  const originError = assertSameOrigin(req);
  if (originError) return originError;
  await ensureSeeded();
  const body = await readJson(req);
  const missing = requireFields(body, ['email', 'password']);
  if (missing) return err(`Missing field: ${missing}`, 422);

  const user = db
    .prepare('SELECT id, name, email, password_hash, type FROM users WHERE lower(email) = lower(?)')
    .get(String(body.email).trim()) as
    | { id: string; name: string; email: string; password_hash: string; type: string }
    | undefined;
  if (!user || !verifyPassword(String(body.password), user.password_hash)) {
    return err('Invalid email or password', 401);
  }

  await createSession(user.id);
  const membership = db
    .prepare(
      `SELECT m.org_id, m.role, o.name AS org_name FROM memberships m
       JOIN organizations o ON o.id = m.org_id WHERE m.user_id = ? AND m.status = 'ACTIVE' LIMIT 1`,
    )
    .get(user.id) as { org_id: string; role: string; org_name: string } | undefined;
  if (membership) {
    writeAudit({
      orgId: membership.org_id,
      userId: user.id,
      userName: user.name,
      action: 'LOGIN',
      entity: 'session',
    });
  }
  return json({
    ok: true,
    user: { id: user.id, name: user.name, email: user.email, type: user.type },
    org: membership ?? null,
  });
}
