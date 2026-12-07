import { cookies } from 'next/headers';
import { db } from './db';
import { newToken } from './crypto';
import type { Role } from './rbac';

const COOKIE = 'bfo_session';
const SESSION_DAYS = 7;

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  type: string;
  title: string | null;
}

export interface Membership {
  org_id: string;
  role: Role;
  org_name: string;
}

export interface AuthContext {
  user: SessionUser;
  memberships: Membership[];
  primaryOrg: Membership | null;
}

export async function createSession(userId: string): Promise<string> {
  const token = newToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(
    token,
    userId,
    expires,
  );
  const jar = await cookies();
  jar.set(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    expires: new Date(expires),
    secure: process.env.NODE_ENV === 'production' && process.env.INSECURE_TLS !== '1',
  });
  return token;
}

export async function destroySession(): Promise<void> {
  try {
    const jar = await cookies();
    const token = jar.get(COOKIE)?.value;
    if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    jar.delete(COOKIE);
  } catch {
    /* no cookie store available */
  }
}

export async function getSessionToken(): Promise<string | null> {
  try {
    const jar = await cookies();
    return jar.get(COOKIE)?.value ?? null;
  } catch {
    return null;
  }
}

/** Resolve the current auth context (user + memberships), or null. */
export async function getAuth(): Promise<AuthContext | null> {
  const token = await getSessionToken();
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT u.id, u.name, u.email, u.type, u.title, s.expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token = ?`,
    )
    .get(token) as
    | { id: string; name: string; email: string; type: string; title: string | null; expires_at: string }
    | undefined;
  if (!row) return null;
  if (row.expires_at < new Date().toISOString()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  const memberships = db
    .prepare(
      `SELECT m.org_id, m.role, o.name AS org_name
       FROM memberships m JOIN organizations o ON o.id = m.org_id
       WHERE m.user_id = ? AND m.status = 'ACTIVE'
       ORDER BY CASE m.role WHEN 'OWNER' THEN 0 WHEN 'MANAGER' THEN 1 WHEN 'STAFF' THEN 2 ELSE 3 END`,
    )
    .all(row.id) as unknown as Membership[];
  const plainMemberships = memberships.map((m) => ({ ...m }));
  return {
    user: { id: row.id, name: row.name, email: row.email, type: row.type, title: row.title },
    memberships: plainMemberships,
    primaryOrg: plainMemberships[0] ?? null,
  };
}

/**
 * Which org does this request operate on?
 * Priority: ?orgId= query → bfo_org cookie (client switcher) → primary membership.
 */
export async function resolveOrgId(auth: AuthContext, url: URL): Promise<string | null> {
  const requested = url.searchParams.get('orgId') || url.searchParams.get('org');
  if (requested) {
    return auth.memberships.some((x) => x.org_id === requested) ? requested : null;
  }
  try {
    const jar = await cookies();
    const c = jar.get('bfo_org')?.value;
    if (c && auth.memberships.some((m) => m.org_id === c)) return c;
  } catch {
    /* no cookie store */
  }
  return auth.primaryOrg?.org_id ?? null;
}

/** Set the active workspace cookie (must be a membership of the user). */
export async function setActiveOrg(auth: AuthContext, orgId: string): Promise<boolean> {
  if (!auth.memberships.some((m) => m.org_id === orgId)) return false;
  const jar = await cookies();
  jar.set('bfo_org', orgId, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
    secure: process.env.NODE_ENV === 'production' && process.env.INSECURE_TLS !== '1',
  });
  return true;
}

export function roleFor(auth: AuthContext, orgId: string): Role | null {
  return auth.memberships.find((m) => m.org_id === orgId)?.role ?? null;
}
