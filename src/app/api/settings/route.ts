import { db } from '@/lib/db';
import { guard, json, err, readJson } from '@/lib/api';
import { isValidGstin, STATE_CODES } from '@/lib/gst';
import { normalizePlan, PLANS } from '@/lib/plans';
import { writeAudit } from '@/lib/audit';

export async function GET(req: Request) {
  const ctx = await guard(req, 'settings:manage');
  if (ctx instanceof Response) return ctx;
  const org = db.prepare('SELECT * FROM organizations WHERE id = ?').get(ctx.orgId);
  return json({ org });
}

export async function PATCH(req: Request) {
  const ctx = await guard(req, 'settings:manage');
  if (ctx instanceof Response) return ctx;
  const b = await readJson(req);
  const gstin = b.gstin !== undefined ? String(b.gstin || '').toUpperCase().trim() || null : undefined;
  if (gstin && !isValidGstin(gstin)) return err('GSTIN format is invalid', 422);
  const stateCode = gstin ? gstin.slice(0, 2) : b.state_code;

  if (b.plan !== undefined) {
    const plan = normalizePlan(b.plan);
    db.prepare('UPDATE organizations SET plan = ? WHERE id = ?').run(plan, ctx.orgId);
    writeAudit({ orgId: ctx.orgId, userId: ctx.auth.user.id, userName: ctx.auth.user.name, action: 'PLAN_CHANGED', entity: 'organization', entityId: ctx.orgId, details: { plan } });
    return json({ ok: true, plan: PLANS[plan] });
  }

  db.prepare(
    `UPDATE organizations SET name = COALESCE(?, name), legal_name = COALESCE(?, legal_name),
      gstin = COALESCE(?, gstin), pan = COALESCE(?, pan), address = COALESCE(?, address),
      state_code = COALESCE(?, state_code), state_name = COALESCE(?, state_name),
      email = COALESCE(?, email), phone = COALESCE(?, phone), website = COALESCE(?, website),
      bank_name = COALESCE(?, bank_name), bank_account = COALESCE(?, bank_account),
      bank_ifsc = COALESCE(?, bank_ifsc), invoice_prefix = COALESCE(?, invoice_prefix),
      fy_start_month = COALESCE(?, fy_start_month)
     WHERE id = ?`,
  ).run(
    b.name ?? null,
    b.legal_name ?? null,
    gstin === undefined ? null : gstin,
    b.pan ?? null,
    b.address ?? null,
    stateCode ?? null,
    stateCode ? STATE_CODES[stateCode] ?? null : b.state_name ?? null,
    b.email ?? null,
    b.phone ?? null,
    b.website ?? null,
    b.bank_name ?? null,
    b.bank_account ?? null,
    b.bank_ifsc ?? null,
    b.invoice_prefix ? String(b.invoice_prefix).slice(0, 10) : null,
    b.fy_start_month != null ? Number(b.fy_start_month) : null,
    ctx.orgId,
  );
  writeAudit({ orgId: ctx.orgId, userId: ctx.auth.user.id, userName: ctx.auth.user.name, action: 'SETTINGS_UPDATED', entity: 'organization', entityId: ctx.orgId });
  return json({ ok: true });
}
