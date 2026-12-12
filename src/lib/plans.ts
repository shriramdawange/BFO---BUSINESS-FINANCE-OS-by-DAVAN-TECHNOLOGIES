/**
 * Subscription plans (Go / Plus / Pro) and backend entitlement checks.
 * Per spec §6: quotas and limits are enforced by the backend, not the UI.
 * Commercial pricing is configurable — these are the working entitlements.
 */
import { db } from './db';
import { round2 } from './format';

export type PlanCode = 'GO' | 'PLUS' | 'PRO';

export interface PlanDef {
  code: PlanCode;
  label: string;
  blurb: string;
  /** Purchase-bill extractions (OCR) allowed per calendar month. */
  ocrPerMonth: number;
  /** Staff logins (memberships) allowed, including the owner. */
  staffSeats: number;
  /** Warehouses / locations allowed. */
  warehouses: number;
}

export const PLANS: Record<PlanCode, PlanDef> = {
  GO: {
    code: 'GO',
    label: 'Go',
    blurb: 'Essential day-to-day billing and business records.',
    ocrPerMonth: 20,
    staffSeats: 2,
    warehouses: 1,
  },
  PLUS: {
    code: 'PLUS',
    label: 'Plus',
    blurb: 'Growth plan — more automation, visibility and capacity.',
    ocrPerMonth: 200,
    staffSeats: 6,
    warehouses: 3,
  },
  PRO: {
    code: 'PRO',
    label: 'Pro',
    blurb: 'Advanced usage — more users, locations and headroom.',
    ocrPerMonth: 10000,
    staffSeats: 100,
    warehouses: 50,
  },
};

export function normalizePlan(value: unknown): PlanCode {
  const v = String(value || '').toUpperCase();
  return v === 'GO' || v === 'PRO' ? v : 'PLUS';
}

export function planOf(orgId: string): PlanDef {
  const row = db.prepare('SELECT plan FROM organizations WHERE id = ?').get(orgId) as
    | { plan: string | null }
    | undefined;
  return PLANS[normalizePlan(row?.plan)];
}

export function currentPeriod(): string {
  return new Date().toISOString().slice(0, 7); // YYYY-MM
}

export function ocrUsage(orgId: string): { period: string; used: number; limit: number } {
  const period = currentPeriod();
  const row = db
    .prepare('SELECT count FROM ocr_usage WHERE org_id = ? AND period = ?')
    .get(orgId, period) as { count: number } | undefined;
  return { period, used: row?.count ?? 0, limit: planOf(orgId).ocrPerMonth };
}

/** Returns null when allowed, otherwise a user-facing quota error message. */
export function checkOcrQuota(orgId: string): string | null {
  const u = ocrUsage(orgId);
  if (u.used >= u.limit) {
    return `OCR quota reached for ${u.period}: ${u.used}/${u.limit} on the ${planOf(orgId).label} plan. Upgrade the plan or enter bills manually.`;
  }
  return null;
}

export function bumpOcrUsage(orgId: string): void {
  const period = currentPeriod();
  db.prepare(
    `INSERT INTO ocr_usage (org_id, period, count) VALUES (?, ?, 1)
     ON CONFLICT(org_id, period) DO UPDATE SET count = count + 1`,
  ).run(orgId, period);
}

export function staffSeatUsage(orgId: string): { used: number; limit: number } {
  const used = (
    db.prepare('SELECT COUNT(*) c FROM memberships WHERE org_id = ?').get(orgId) as { c: number }
  ).c;
  return { used, limit: planOf(orgId).staffSeats };
}

/** null when a new seat is allowed, otherwise the error message. */
export function checkStaffSeat(orgId: string): string | null {
  const s = staffSeatUsage(orgId);
  if (s.used >= s.limit) {
    return `Staff seat limit reached (${s.used}/${s.limit}) on the ${planOf(orgId).label} plan. Upgrade to invite more people.`;
  }
  return null;
}

export function warehouseUsage(orgId: string): { used: number; limit: number } {
  const used = (
    db.prepare('SELECT COUNT(*) c FROM warehouses WHERE org_id = ?').get(orgId) as { c: number }
  ).c;
  return { used, limit: planOf(orgId).warehouses };
}

export function checkWarehouseLimit(orgId: string): string | null {
  const w = warehouseUsage(orgId);
  if (w.used >= w.limit) {
    return `Warehouse limit reached (${w.used}/${w.limit}) on the ${planOf(orgId).label} plan. Upgrade for more locations.`;
  }
  return null;
}

/** Snapshot for the settings screen. */
export function planSnapshot(orgId: string): {
  plan: PlanDef;
  ocr: { used: number; limit: number; period: string };
  seats: { used: number; limit: number };
  warehouses: { used: number; limit: number };
} {
  const ocr = ocrUsage(orgId);
  return {
    plan: planOf(orgId),
    ocr: { used: ocr.used, limit: ocr.limit, period: ocr.period },
    seats: staffSeatUsage(orgId),
    warehouses: warehouseUsage(orgId),
  };
}
