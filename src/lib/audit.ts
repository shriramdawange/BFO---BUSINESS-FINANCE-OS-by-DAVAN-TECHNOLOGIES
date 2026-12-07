import { db } from './db';
import { newId } from './crypto';

export interface AuditInput {
  orgId: string;
  userId?: string | null;
  userName?: string | null;
  action: string;
  entity?: string;
  entityId?: string;
  details?: unknown;
}

/** Append an immutable audit-trail entry. Never throws. */
export function writeAudit(input: AuditInput): void {
  try {
    db.prepare(
      `INSERT INTO audit_logs (id, org_id, user_id, user_name, action, entity, entity_id, details)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      newId('aud'),
      input.orgId,
      input.userId ?? null,
      input.userName ?? null,
      input.action,
      input.entity ?? null,
      input.entityId ?? null,
      input.details ? JSON.stringify(input.details) : null,
    );
  } catch (e) {
    console.error('audit write failed', e);
  }
}

export interface AuditRow {
  id: string;
  user_name: string | null;
  action: string;
  entity: string | null;
  entity_id: string | null;
  details: string | null;
  created_at: string;
}

export function listAudit(orgId: string, limit = 200): AuditRow[] {
  return db
    .prepare(
      `SELECT id, user_name, action, entity, entity_id, details, created_at
       FROM audit_logs WHERE org_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?`,
    )
    .all(orgId, limit) as unknown as AuditRow[];
}
