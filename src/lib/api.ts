import { getAuth, resolveOrgId, roleFor, type AuthContext } from './auth';
import { can, type Action, type Role } from './rbac';

export function json(data: unknown, status = 200): Response {
  return Response.json(data, { status });
}

export function err(message: string, status = 400, extra?: Record<string, unknown>): Response {
  return Response.json({ error: message, ...extra }, { status });
}

export class HttpError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export interface ReqCtx {
  auth: AuthContext;
  orgId: string;
  role: Role;
  url: URL;
}

/**
 * Standard guard for org-scoped API routes:
 * 401 when logged out, 404 when org missing/foreign, 403 when action denied.
 */
export async function guard(
  req: Request,
  action?: Action,
): Promise<ReqCtx | Response> {
  const auth = await getAuth();
  if (!auth) return err('Not authenticated', 401);
  const url = new URL(req.url);
  const orgId = await resolveOrgId(auth, url);
  if (!orgId) return err('No accessible workspace for this request', 404);
  const role = roleFor(auth, orgId);
  if (!role) return err('Not a member of this workspace', 403);
  if (action && !can(role, action)) return err('You do not have permission for this action', 403);
  return { auth, orgId, role, url };
}

export async function readJson(req: Request): Promise<Record<string, any>> {
  try {
    const body = await req.json();
    return body && typeof body === 'object' ? body : {};
  } catch {
    return {};
  }
}

export function requireFields(body: Record<string, any>, fields: string[]): string | null {
  for (const f of fields) {
    const v = body[f];
    if (v === undefined || v === null || v === '') return f;
  }
  return null;
}

/** Convert a JSON body into a validated numeric field set. */
export function numField(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}
