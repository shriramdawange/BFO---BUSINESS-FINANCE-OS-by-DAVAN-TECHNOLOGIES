import { db } from '@/lib/db';
import { guard, json, err, readJson } from '@/lib/api';
import { newId } from '@/lib/crypto';
import { isValidGstin, STATE_CODES } from '@/lib/gst';
import { writeAudit } from '@/lib/audit';

export async function GET(req: Request) {
  const ctx = await guard(req, 'party:manage');
  if (ctx instanceof Response) return ctx;
  const q = ctx.url.searchParams.get('q') || '';
  const rows = q
    ? db
        .prepare(
          `SELECT * FROM customers WHERE org_id = ? AND (name LIKE ? OR gstin LIKE ? OR phone LIKE ?)
           ORDER BY name`,
        )
        .all(ctx.orgId, `%${q}%`, `%${q}%`, `%${q}%`)
    : db.prepare('SELECT * FROM customers WHERE org_id = ? ORDER BY name').all(ctx.orgId);
  return json({ customers: rows });
}

export async function POST(req: Request) {
  const ctx = await guard(req, 'party:manage');
  if (ctx instanceof Response) return ctx;
  const b = await readJson(req);
  if (!b.name) return err('Customer name is required', 422);
  const gstin = String(b.gstin || '').toUpperCase().trim() || null;
  if (gstin && !isValidGstin(gstin)) return err('GSTIN format is invalid', 422);
  const stateCode = gstin ? gstin.slice(0, 2) : String(b.state_code || '27');
  const id = newId('cus');
  db.prepare(
    `INSERT INTO customers (id, org_id, name, gstin, pan, state_code, state_name, address, email, phone, contact, credit_days, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    ctx.orgId,
    String(b.name).trim(),
    gstin,
    gstin ? gstin.slice(2, 12) : b.pan || null,
    stateCode,
    STATE_CODES[stateCode] || b.state_name || 'Maharashtra',
    b.address || null,
    b.email || null,
    b.phone || null,
    b.contact || null,
    Number(b.credit_days) || 30,
    b.notes || null,
  );
  writeAudit({ orgId: ctx.orgId, userId: ctx.auth.user.id, userName: ctx.auth.user.name, action: 'CUSTOMER_CREATED', entity: 'customer', entityId: id, details: { name: b.name } });
  return json({ id }, 201);
}
