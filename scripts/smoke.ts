/**
 * BFO end-to-end smoke suite — run against a live server:
 *
 *   npm run build && npm start &
 *   npx tsx scripts/seed.ts --force   # optional clean data
 *   npx tsx scripts/smoke.ts
 *
 * Covers: auth + RBAC, billing (incl. POS checkout), purchases + duplicate
 * detection, products + barcode, expenses + P&L, reports incl. Z-report,
 * GST, insights + AI fallbacks, OCR, notifications, plan entitlements,
 * team, settings, audit. Exits non-zero on any failure.
 */
import type { IncomingHttpHeaders } from 'node:http';

const BASE = process.env.SMOKE_BASE || 'http://127.0.0.1:3000';
let passed = 0;
let failed = 0;
const failures: string[] = [];

function t(name: string, cond: boolean, detail = ''): void {
  if (cond) {
    passed++;
    console.log(`PASS ${name}`);
  } else {
    failed++;
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
    console.log(`FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

class Client {
  cookie = '';
  async req(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<{ status: number; json: any; text: string }> {
    const headers: Record<string, string> = {};
    if (this.cookie) headers.cookie = this.cookie;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const sc = res.headers.getSetCookie?.() ?? [];
    for (const c of sc) {
      const pair = c.split(';')[0];
      if (pair.startsWith('bfo_session=')) this.cookie = pair;
    }
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* html */
    }
    return { status: res.status, json, text };
  }
}

async function login(email: string, password = 'demo123'): Promise<Client> {
  const c = new Client();
  const r = await c.req('POST', '/api/auth/login', { email, password });
  if (r.status !== 200) throw new Error(`login failed for ${email}: ${r.status}`);
  return c;
}

function uniq(): string {
  return `smoke${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
}

async function page(c: Client, path: string, marker: string): Promise<void> {
  const r = await c.req('GET', path);
  t(`page ${path}`, r.status === 200 && r.text.includes(marker), `status ${r.status}`);
}

async function main() {
  console.log(`— smoke against ${BASE} —`);

  // ===== auth =====
  const owner = await login('owner@demo.com');
  t('login owner', true);
  const me = await owner.req('GET', '/api/auth/me');
  t('auth/me', me.status === 200 && !!me.json?.user?.email, JSON.stringify(me.json).slice(0, 80));

  // ===== pages render =====
  await page(owner, '/dashboard', 'Revenue (30d)');
  await page(owner, '/pos', 'POS Billing');
  await page(owner, '/expenses', 'Record expense');
  await page(owner, '/assistant', 'AI Assistant');
  await page(owner, '/insights', 'AI insights');
  await page(owner, '/invoices', 'Invoices');
  await page(owner, '/purchases/ocr', 'OCR');
  await page(owner, '/products', 'Products');
  await page(owner, '/customers', 'Customers');
  await page(owner, '/suppliers', 'Suppliers');
  await page(owner, '/inventory', 'Inventory');
  await page(owner, '/accounting', 'Accounting');
  await page(owner, '/gst', 'GST');
  await page(owner, '/team', 'Team');
  await page(owner, '/settings', 'Workspace settings');

  // ===== products + barcode =====
  const prods = await owner.req('GET', '/api/products');
  const withBarcode = (prods.json?.products || []).filter((p: any) => p.barcode);
  t('products have barcodes', prods.status === 200 && withBarcode.length > 0, `${withBarcode.length} barcoded`);
  const bc = withBarcode[0]?.barcode || '';
  const search = await owner.req('GET', `/api/products?q=${encodeURIComponent(bc)}`);
  t('barcode search finds product', (search.json?.products || []).some((p: any) => p.barcode === bc));
  const sku = `SMK-${uniq().toUpperCase()}`;
  const created = await owner.req('POST', '/api/products', {
    sku,
    name: 'Smoke Test Widget',
    sale_price: 199,
    gst_rate: 18,
    barcode: '8909999999999',
  });
  t('product create', created.status === 201, String(created.status));
  const dupSku = await owner.req('POST', '/api/products', { sku, name: 'dup' });
  t('duplicate SKU → 409', dupSku.status === 409, String(dupSku.status));

  // ===== POS checkout (server-confirmed payment) =====
  const posProduct = withBarcode[0];
  const posInv = await owner.req('POST', '/api/invoices', {
    items: [{ product_id: posProduct.id, description: posProduct.name, qty: 2, unit_price: posProduct.sale_price, gst_rate: posProduct.gst_rate }],
    customer_name: 'Walk-in Customer',
    status: 'SENT',
    payment_mode: 'UPI',
    pay_now: true,
    issue_date: new Date().toISOString().slice(0, 10),
  });
  t('POS checkout creates invoice', posInv.status === 201, `${posInv.status} ${JSON.stringify(posInv.json).slice(0, 120)}`);
  const posFull = await owner.req('GET', `/api/invoices/${posInv.json?.id}`);
  t(
    'POS invoice fully paid + mode stored',
    posFull.status === 200 &&
      posFull.json?.invoice?.amount_paid === posFull.json?.invoice?.total &&
      posFull.json?.invoice?.payment_mode === 'UPI',
    `paid=${posFull.json?.invoice?.amount_paid} total=${posFull.json?.invoice?.total} mode=${posFull.json?.invoice?.payment_mode}`,
  );
  t('POS receipt has items', (posFull.json?.items || []).length === 1);

  // ===== Z-report =====
  const z = await owner.req('GET', '/api/reports/zreport');
  t(
    'Z-report counts today sales',
    z.status === 200 && z.json?.sales?.count >= 1 && typeof z.json?.sales?.total === 'number',
    JSON.stringify(z.json?.sales).slice(0, 100),
  );

  // ===== classic invoice lifecycle =====
  const inv = await owner.req('POST', '/api/invoices', {
    items: [{ description: 'Consulting retainer', qty: 1, unit_price: 25000, gst_rate: 18 }],
    customer_name: 'Smoke Customer',
    status: 'SENT',
  });
  t('invoice create', inv.status === 201, String(inv.status));
  const invId = inv.json?.id;
  const invPre = await owner.req('GET', `/api/invoices/${invId}`);
  const outstanding = Number(invPre.json?.invoice?.total) - Number(invPre.json?.invoice?.amount_paid);
  const pay = await owner.req('POST', `/api/invoices/${invId}/pay`, { amount: outstanding, mode: 'CASH' });
  t('invoice pay', pay.status === 201, String(pay.status));
  const invAfter = await owner.req('GET', `/api/invoices/${invId}`);
  t('invoice marked paid', invAfter.json?.invoice?.amount_paid === invAfter.json?.invoice?.total);

  // ===== purchases + duplicate detection =====
  const supplierGstin = '27AAECS1234M1ZQ';
  const billNo = `SMK/${Date.now().toString(36).toUpperCase()}`;
  const pur = await owner.req('POST', '/api/purchases', {
    supplier_name: 'Sharma Electricals & Co',
    supplier_gstin: supplierGstin,
    invoice_date: new Date().toISOString().slice(0, 10),
    number: billNo,
    items: [{ description: 'LED Panel', qty: 10, unit_price: 385, gst_rate: 18 }],
  });
  t('purchase create', pur.status === 201, `${pur.status} ${JSON.stringify(pur.json).slice(0, 100)}`);
  const purDup = await owner.req('POST', '/api/purchases', {
    supplier_name: 'Sharma Electricals & Co',
    supplier_gstin: supplierGstin,
    invoice_date: new Date().toISOString().slice(0, 10),
    number: billNo,
    items: [{ description: 'LED Panel', qty: 10, unit_price: 385, gst_rate: 18 }],
  });
  t(
    'duplicate supplier bill → 409',
    purDup.status === 409 && purDup.json?.code === 'DUPLICATE_PURCHASE',
    `${purDup.status} ${purDup.json?.code || ''}`,
  );
  const purForce = await owner.req('POST', '/api/purchases', {
    supplier_name: 'Sharma Electricals & Co',
    supplier_gstin: supplierGstin,
    invoice_date: new Date().toISOString().slice(0, 10),
    number: billNo,
    force: true,
    items: [{ description: 'LED Panel', qty: 5, unit_price: 385, gst_rate: 18 }],
  });
  t('force override posts duplicate', purForce.status === 201, String(purForce.status));

  // ===== expenses + P&L =====
  const pnlBefore = await owner.req('GET', '/api/reports/pnl');
  const expBefore = Number(pnlBefore.json?.totalExpense ?? 0);
  const exp = await owner.req('POST', '/api/expenses', {
    spent_date: new Date().toISOString().slice(0, 10),
    category_code: '5300',
    amount: 1500,
    mode: 'BANK',
    payee: 'Meta Ads',
  });
  t('expense create', exp.status === 201, `${exp.status} ${JSON.stringify(exp.json).slice(0, 100)}`);
  const pnlAfter = await owner.req('GET', '/api/reports/pnl');
  const expAfter = Number(pnlAfter.json?.totalExpense ?? 0);
  t('P&L expense increased', expAfter >= expBefore + 1500, `${expBefore} → ${expAfter}`);
  const expList = await owner.req('GET', '/api/expenses');
  t('expense listed', expList.status === 200 && (expList.json?.expenses || []).some((e: any) => e.id === exp.json?.id));
  const rev = await owner.req('DELETE', `/api/expenses/${exp.json?.id}`);
  t('expense reverse', rev.status === 200, String(rev.status));
  const revAgain = await owner.req('DELETE', `/api/expenses/${exp.json?.id}`);
  t('double reverse → 409', revAgain.status === 409, String(revAgain.status));
  const pnlReverted = await owner.req('GET', '/api/reports/pnl');
  const expReverted = Number(pnlReverted.json?.totalExpense ?? 0);
  t('P&L after reversal ≈ before', Math.abs(expReverted - expBefore) < 0.01, `${expBefore} vs ${expReverted}`);

  // ===== notifications =====
  const ntf = await owner.req('GET', '/api/notifications');
  t(
    'notifications endpoint works',
    ntf.status === 200 && Array.isArray(ntf.json?.notifications) && typeof ntf.json?.unread === 'number',
    JSON.stringify({ s: ntf.status, n: ntf.json?.notifications?.length, u: ntf.json?.unread }),
  );
  const ntfRead = await owner.req('POST', '/api/notifications', { all: true });
  t('mark all read', ntfRead.status === 200);
  const ntf2 = await owner.req('GET', '/api/notifications');
  t('unread cleared', ntf2.json?.unread === 0, String(ntf2.json?.unread));

  // ===== reports =====
  for (const r of ['pnl', 'trial-balance', 'balance-sheet']) {
    const rr = await owner.req('GET', `/api/reports/${r}`);
    t(`report ${r}`, rr.status === 200 && rr.json && !rr.json.error, String(rr.status));
  }
  const accts = await owner.req('GET', '/api/accounts');
  const firstAcct = (accts.json?.accounts || [])[0]?.id;
  const ledger = await owner.req('GET', `/api/reports/ledger?account_id=${firstAcct || ''}`);
  t('report ledger', ledger.status === 200 && !!ledger.json, String(ledger.status));

  // ===== GST =====
  for (const r of ['gstr1', 'gstr3b', 'itc']) {
    const rr = await owner.req('GET', `/api/gst/${r}`);
    t(`gst ${r}`, rr.status === 200 && rr.json && !rr.json.error, String(rr.status));
  }

  // ===== insights + AI fallbacks (no key configured) =====
  const ins = await owner.req('GET', '/api/insights');
  t('rule insights', ins.status === 200 && (ins.json?.insights || []).length > 0);
  t('ai flag exposed', ins.json?.ai && typeof ins.json.ai.enabled === 'boolean');
  const gen = await owner.req('POST', '/api/insights/generate');
  t('AI generate → clean 400 without key', gen.status === 400 && gen.json?.code === 'AI_DISABLED', `${gen.status}`);
  const asst = await owner.req('POST', '/api/assistant', { question: 'how much is overdue?' });
  t('assistant → clean 400 without key', asst.status === 400 && asst.json?.code === 'AI_DISABLED', `${asst.status}`);

  // ===== OCR =====
  const sample = await owner.req('POST', '/api/ocr', { sample: true });
  t('OCR sample parses 3 items', sample.status === 200 && sample.json?.items?.length === 3, String(sample.json?.items?.length));
  const ocrText = await owner.req('POST', '/api/ocr', {
    text: 'TAX INVOICE\nSupplier: Test Suppliers\nGSTIN: 27AAECS1234M1ZQ\nInvoice No: T/001\nDate: 05-12-2026\nLine items:\nWidget | HSN 9999 | 2 PCS x 100.00 | 18% = 360.00\nTaxable Value: 200.00\nTotal Tax: 36.00\nGrand Total: 236.00',
  });
  t('OCR text extraction', ocrText.status === 200 && ocrText.json?.mode === 'parsed');

  // ===== plan entitlements =====
  const planGo = await owner.req('PATCH', '/api/settings', { plan: 'GO' });
  t('switch plan → GO', planGo.status === 200 && planGo.json?.plan?.label === 'Go', JSON.stringify(planGo.json).slice(0, 80));
  const wh = await owner.req('POST', '/api/warehouses', { name: `Smoke WH ${uniq()}` });
  t('GO warehouse limit → 402', wh.status === 402 && wh.json?.code === 'PLAN_LIMIT', `${wh.status} ${wh.json?.code || wh.json?.error || ''}`);
  const seat = await owner.req('POST', '/api/team', { email: `${uniq()}@example.com`, role: 'STAFF' });
  t('GO staff seat limit → 402', seat.status === 402 && seat.json?.code === 'PLAN_LIMIT', `${seat.status} ${seat.json?.code || ''}`);
  const planPlus = await owner.req('PATCH', '/api/settings', { plan: 'PLUS' });
  t('switch plan → PLUS', planPlus.status === 200 && planPlus.json?.plan?.label === 'Plus');
  const wh2 = await owner.req('POST', '/api/warehouses', { name: `Smoke WH2 ${uniq()}` });
  t('PLUS warehouse allowed', wh2.status === 201, String(wh2.status));

  // ===== team invite (after plan restored) =====
  const invite = await owner.req('POST', '/api/team', { email: `${uniq()}@example.com`, role: 'STAFF' });
  t('team invite returns temp password', invite.status === 201 && !!invite.json?.tempPassword, `${invite.status}`);

  // ===== settings =====
  const st = await owner.req('PATCH', '/api/settings', { name: 'Aurora Traders Pvt Ltd' });
  t('settings update', st.status === 200 && st.json?.ok === true);

  // ===== audit =====
  const audit = await owner.req('GET', '/api/audit?limit=5');
  t('audit trail populated', audit.status === 200 && (audit.json?.entries || []).length > 0, String(audit.json?.entries?.length));

  // ===== RBAC =====
  const staff = await login('staff@demo.com');
  const staffTeam = await staff.req('POST', '/api/team', { email: 'x@example.com', role: 'STAFF' });
  t('staff cannot invite (403)', staffTeam.status === 403, String(staffTeam.status));
  const staffSettings = await staff.req('PATCH', '/api/settings', { name: 'Hacked' });
  t('staff cannot change settings (403)', staffSettings.status === 403, String(staffSettings.status));
  const staffExpense = await staff.req('POST', '/api/expenses', { spent_date: '2026-12-01', category_code: '5900', amount: 10 });
  t('staff cannot post expense (403)', staffExpense.status === 403, String(staffExpense.status));

  // ===== session lifecycle =====
  await owner.req('POST', '/api/auth/logout');
  const after = await owner.req('GET', '/api/auth/me');
  t('logout invalidates session', after.status === 401 || after.status === 403, String(after.status));

  // ===== summary =====
  console.log(`\n===== RESULTS: ${passed} passed, ${failed} failed =====`);
  if (failed) {
    for (const f of failures) console.log(`  ✗ ${f}`);
    process.exit(1);
  }
}

main().catch((e) => {
  console.error('SMOKE CRASHED:', e);
  process.exit(1);
});
