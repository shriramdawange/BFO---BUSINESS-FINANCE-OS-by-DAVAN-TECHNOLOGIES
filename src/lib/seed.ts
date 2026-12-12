/**
 * Demo dataset for Business Finance OS.
 * Seeds three organisations (a SME + two professional-service clients),
 * full books with auto-posted double-entry journals, GST data with
 * deliberate ITC mismatches, and professional-console tasks.
 */
import { db, tx } from '../lib/db';
import { hashPassword, newId } from '../lib/crypto';
import { ensureAccounts, postInvoice, postPayment, postPurchase, moveStock, accountByCode, postJournal } from '../lib/accounting';
import { computeLine } from '../lib/gst';
import { round2, todayISO, addDays } from '../lib/format';
import { writeAudit } from '../lib/audit';

// ---------- deterministic PRNG ----------
let _s = 0x9e3779b9;
function srand(seed: number) {
  _s = seed >>> 0;
}
function rnd(): number {
  _s = (_s + 0x6d2b79f5) >>> 0;
  let t = _s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function ri(min: number, max: number): number {
  return Math.floor(rnd() * (max - min + 1)) + min;
}
function pick<T>(arr: T[]): T {
  return arr[Math.floor(rnd() * arr.length)];
}
function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return todayISO(d);
}
function monthsAgo(n: number, day = 10): string {
  const d = new Date();
  d.setMonth(d.getMonth() - n, day);
  return todayISO(d);
}

const TABLES = [
  'sessions', 'audit_logs', 'tasks', 'notifications', 'expenses', 'ocr_usage', 'gst_filings', 'gstr2b_records',
  'journal_lines', 'journal_entries', 'accounts', 'purchase_items', 'purchases',
  'payments', 'invoice_items', 'invoices', 'stock_moves', 'inventory_levels',
  'warehouses', 'products', 'suppliers', 'customers', 'counters',
  'memberships', 'organizations', 'users',
];

export function wipeAll(): void {
  tx(() => {
    for (const t of TABLES) db.exec(`DELETE FROM ${t}`);
  });
}

export function runSeedIfEmpty(): void {
  const { c } = db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number };
  if (c > 0) return;
  runSeed();
}

// ---------- helpers ----------

interface SeedItem {
  product_id: string | null;
  description: string;
  hsn: string;
  unit: string;
  qty: number;
  unit_price: number;
  gst_rate: number;
  discount_pct?: number;
}

function calcTotals(items: SeedItem[], interState: boolean) {
  let subtotal = 0;
  let tax = 0;
  let discount = 0;
  for (const it of items) {
    const r = computeLine(
      { qty: it.qty, unit_price: it.unit_price, discount_pct: it.discount_pct || 0, gst_rate: it.gst_rate },
      interState,
    );
    subtotal = round2(subtotal + r.taxable);
    tax = round2(tax + r.tax);
    discount = round2(discount + it.qty * it.unit_price * ((it.discount_pct || 0) / 100));
  }
  const gross = round2(subtotal + tax);
  const total = Math.round(gross);
  const round_off = round2(total - gross);
  return { subtotal, discount_total: discount, tax_total: tax, round_off, total };
}

// ---------- seed ----------

export function runSeed(): void {
  if (process.env.NODE_ENV === 'production') {
    const existing = db.prepare(
      'SELECT (SELECT COUNT(*) FROM users) + (SELECT COUNT(*) FROM organizations) AS total',
    ).get() as { total: number };
    if (existing.total > 0 && process.env.BFO_ALLOW_DESTRUCTIVE_SEED !== 'true') {
      throw new Error('Refusing to wipe production business data. Set BFO_ALLOW_DESTRUCTIVE_SEED=true only for a controlled recovery.');
    }
  }
  srand(20261207);
  wipeAll();

  const now = todayISO();

  // ============ USERS ============
  const users = [
    { id: newId('usr'), name: 'Priya Sharma', email: 'owner@demo.com', type: 'BUSINESS', title: 'Director' },
    { id: newId('usr'), name: 'Rahul Verma', email: 'manager@demo.com', type: 'BUSINESS', title: 'Operations Manager' },
    { id: newId('usr'), name: 'Amit Patil', email: 'staff@demo.com', type: 'BUSINESS', title: 'Sales Executive' },
    { id: newId('usr'), name: 'CA Meera Iyer', email: 'ca@demo.com', type: 'PROFESSIONAL', title: 'Chartered Accountant' },
    { id: newId('usr'), name: 'Rohan Desai', email: 'client@demo.com', type: 'BUSINESS', title: 'Partner' },
  ];
  const pw = hashPassword('demo123');
  const insU = db.prepare(
    'INSERT INTO users (id, name, email, password_hash, type, title) VALUES (?, ?, ?, ?, ?, ?)',
  );
  for (const u of users) insU.run(u.id, u.name, u.email, pw, u.type, u.title);

  // ============ ORGANISATIONS ============
  const orgs = [
    {
      id: newId('org'),
      name: 'Aurora Traders Pvt Ltd',
      legal_name: 'Aurora Traders Private Limited',
      gstin: '27AAACA1234A1Z5',
      pan: 'AAACA1234A',
      state_code: '27',
      state_name: 'Maharashtra',
      address: 'Unit 402, Sunrise Plaza, Andheri East, Mumbai 400069',
      email: 'accounts@auroratraders.in',
      phone: '+91 98200 11223',
      bank_name: 'HDFC Bank',
      bank_account: '50200045678901',
      bank_ifsc: 'HDFC0000123',
    },
    {
      id: newId('org'),
      name: 'Sunrise Retail Mart',
      legal_name: 'Sunrise Retail Mart LLP',
      gstin: '24AAFFS5566P1ZQ',
      pan: 'AAFFS5566P',
      state_code: '24',
      state_name: 'Gujarat',
      address: 'Shop 12, Ratan Market, Ahmedabad 380015',
      email: 'hello@sunriseretail.in',
      phone: '+91 99090 44556',
      bank_name: 'ICICI Bank',
      bank_account: '002305001234',
      bank_ifsc: 'ICIC0000023',
    },
    {
      id: newId('org'),
      name: 'Deccan Distributors',
      legal_name: 'Deccan Distributors',
      gstin: '29ABCDE7890F1Z3',
      pan: 'ABCDE7890F',
      state_code: '29',
      state_name: 'Karnataka',
      address: '14th Cross, Jayanagar, Bengaluru 560041',
      email: 'ops@deccandist.in',
      phone: '+91 98450 77889',
      bank_name: 'SBI',
      bank_account: '38123456789',
      bank_ifsc: 'SBIN0001234',
    },
  ];
  const insO = db.prepare(
    `INSERT INTO organizations (id, name, legal_name, gstin, pan, address, state_code, state_name, email, phone, bank_name, bank_account, bank_ifsc)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const o of orgs) {
    insO.run(o.id, o.name, o.legal_name, o.gstin, o.pan, o.address, o.state_code, o.state_name, o.email, o.phone, o.bank_name, o.bank_account, o.bank_ifsc);
  }
  const [org1, org2, org3] = orgs;

  // ============ MEMBERSHIPS ============
  const insM = db.prepare(
    'INSERT INTO memberships (id, user_id, org_id, role) VALUES (?, ?, ?, ?)',
  );
  insM.run(newId('mem'), users[0].id, org1.id, 'OWNER');
  insM.run(newId('mem'), users[1].id, org1.id, 'MANAGER');
  insM.run(newId('mem'), users[2].id, org1.id, 'STAFF');
  insM.run(newId('mem'), users[3].id, org1.id, 'ACCOUNTANT');
  insM.run(newId('mem'), users[3].id, org2.id, 'ACCOUNTANT');
  insM.run(newId('mem'), users[3].id, org3.id, 'ACCOUNTANT');
  insM.run(newId('mem'), users[4].id, org2.id, 'OWNER');
  insM.run(newId('mem'), users[0].id, org2.id, 'MANAGER');
  insM.run(newId('mem'), users[0].id, org3.id, 'MANAGER');

  // ============ WAREHOUSES + OPENING CAPITAL ============
  function seedWarehouse(orgId: string, name: string, location: string, isDefault: number): string {
    const id = newId('wh');
    db.prepare('INSERT INTO warehouses (id, org_id, name, location, is_default) VALUES (?, ?, ?, ?, ?)').run(
      id, orgId, name, location, isDefault,
    );
    return id;
  }
  const wh1a = seedWarehouse(org1.id, 'Main Warehouse', 'Andheri East, Mumbai', 1);
  seedWarehouse(org1.id, 'Retail Counter', 'Andheri East store', 0);

  function seedProducts(orgId: string, whId: string, list: Array<[string, string, string, number, number, number, number, number]>): Array<{ id: string; name: string; sku: string; hsn: string; purchase_price: number; sale_price: number; gst_rate: number }> {
    // sku, name, hsn, gst, sale, purchase, openingStock, reorder
    const out: Array<{ id: string; name: string; sku: string; hsn: string; purchase_price: number; sale_price: number; gst_rate: number }> = [];
    const insP = db.prepare(
      `INSERT INTO products (id, org_id, sku, name, hsn_code, unit, gst_rate, sale_price, purchase_price, opening_stock, reorder_level, barcode)
       VALUES (?, ?, ?, ?, ?, 'PCS', ?, ?, ?, ?, ?, ?)`,
    );
    let bn = 0;
    for (const [sku, name, hsn, gst, sale, purchase, stock, reorder] of list) {
      const id = newId('prd');
      bn += 1;
      // Deterministic EAN-13-style barcode so POS scanning works out of the box
      const barcode = `890${String(1000000000 + bn * 7919).padStart(10, '0')}`;
      insP.run(id, orgId, sku, name, hsn, gst, sale, purchase, stock, reorder, barcode);
      if (stock > 0) {
        moveStock({ orgId, productId: id, warehouseId: whId, delta: stock, reason: 'OPENING', note: 'Opening balance', createdBy: users[0].id });
      }
      out.push({ id, name, sku, hsn, purchase_price: purchase, sale_price: sale, gst_rate: gst });
    }
    return out;
  }

  const p1 = seedProducts(org1.id, wh1a, [
    ['ARD-100', 'Arduino Uno R4 WiFi', '8543', 18, 3200, 2350, 60, 15],
    ['RPI-5', 'Raspberry Pi 5 (8GB)', '8542', 18, 7800, 6100, 35, 10],
    ['ESP-32', 'ESP32 DevKit V1', '8542', 18, 690, 410, 220, 50],
    ['LCD-16', 'LCD 16x2 Display', '8531', 18, 340, 185, 140, 40],
    ['PWR-12', '12V 2A Power Adapter', '8504', 18, 520, 310, 95, 30],
    ['SOL-5', '5W Solar Panel', '8541', 12, 950, 640, 48, 15],
    ['BAT-37', 'Li-ion 3.7V 2600mAh Cell', '8507', 18, 450, 285, 180, 50],
    ['SNS-TEMP', 'DHT22 Temp+Humidity Sensor', '9032', 12, 480, 265, 110, 30],
    ['MTR-SG9', 'SG90 Servo Motor', '8501', 18, 210, 118, 260, 60],
    ['CBL-USB', 'USB-C Braided Cable 1m', '8544', 18, 299, 145, 320, 80],
    ['HAT-DR', 'Motor Driver HAT L293D', '8542', 18, 560, 330, 70, 20],
    ['KIT-BAS', 'Beginner Electronics Kit', '8543', 18, 2450, 1620, 40, 10],
    ['RAS-CAM', 'Pi Camera Module v3', '8525', 18, 4100, 3050, 22, 8],
    ['SOL-CONN', 'MC4 Solar Connector Pair', '8536', 28, 180, 92, 150, 40],
  ]);

  const p2 = seedProducts(org2.id, seedWarehouse(org2.id, 'Store', 'Ahmedabad', 1), [
    ['GRO-001', 'Toor Dal 1kg', '0713', 5, 165, 132, 240, 60],
    ['GRO-002', 'Basmati Rice 5kg', '1006', 5, 720, 590, 120, 30],
    ['GRO-003', 'Sunflower Oil 1L', '1512', 5, 148, 121, 180, 45],
    ['SNK-001', 'Masala Chips 90g', '2005', 12, 40, 27, 400, 100],
    ['BEV-001', 'Mango Juice 1L', '2009', 12, 110, 78, 150, 40],
    ['HOM-001', 'Dishwash Bar 300g', '3401', 18, 60, 41, 200, 50],
  ]);

  const p3 = seedProducts(org3.id, seedWarehouse(org3.id, 'Godown', 'Bengaluru', 1), [
    ['ELE-101', 'LED Bulb 9W', '9405', 12, 115, 74, 500, 120],
    ['ELE-102', 'Ceiling Fan 1200mm', '8414', 18, 2150, 1680, 60, 15],
    ['ELE-103', 'Switch Socket 6A', '8536', 18, 175, 108, 300, 80],
    ['ELE-104', 'Inverter 600VA', '8504', 18, 3650, 2820, 25, 8],
    ['ELE-105', 'MCB 32A Double Pole', '8536', 18, 340, 215, 140, 40],
  ]);

  // Opening capital entry (6 months ago): bank + inventory value → capital
  function openingEntry(orgId: string, bankAmount: number, stockValue: number, date: string) {
    ensureAccounts(orgId);
    const bank = accountByCode(orgId, '1010');
    const inv = accountByCode(orgId, '1200');
    const cap = accountByCode(orgId, '3000');
    postJournal({
      orgId,
      date,
      memo: 'Opening balances — capital introduced & opening stock',
      refType: 'MANUAL',
      lines: [
        { accountId: bank.id, debit: bankAmount },
        { accountId: inv.id, debit: stockValue },
        { accountId: cap.id, credit: round2(bankAmount + stockValue) },
      ],
    });
  }
  const stockValue1 = round2(p1.reduce((s, p) => s + p.purchase_price * (db.prepare('SELECT COALESCE(SUM(qty),0) q FROM inventory_levels WHERE product_id = ?').get(p.id) as { q: number }).q, 0));
  openingEntry(org1.id, 2500000, stockValue1, monthsAgo(6, 1));
  const stockValue2 = round2(p2.reduce((s, p) => s + p.purchase_price * 40, 0));
  openingEntry(org2.id, 600000, stockValue2, monthsAgo(6, 1));
  const stockValue3 = round2(p3.reduce((s, p) => s + p.purchase_price * 30, 0));
  openingEntry(org3.id, 900000, stockValue3, monthsAgo(6, 1));

  // ============ CUSTOMERS / SUPPLIERS (org1) ============
  interface Party { id: string; name: string; gstin: string | null; state_code: string; state_name: string }
  function seedCustomers(orgId: string, list: Array<[string, string | null, string, string, string]>): Party[] {
    const out: Party[] = [];
    const ins = db.prepare(
      `INSERT INTO customers (id, org_id, name, gstin, state_code, state_name, address, email, phone, credit_days)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const [name, gstin, sc, sn, city] of list) {
      const id = newId('cus');
      ins.run(id, orgId, name, gstin, sc, sn, `${city}`, `${name.toLowerCase().replace(/[^a-z]/g, '')}@example.com`, `+91 9${ri(100000000, 999999999)}`, pick([15, 30, 30, 45]));
      out.push({ id, name, gstin, state_code: sc, state_name: sn });
    }
    return out;
  }
  function seedSuppliers(orgId: string, list: Array<[string, string | null, string, string, string]>): Party[] {
    const out: Party[] = [];
    const ins = db.prepare(
      `INSERT INTO suppliers (id, org_id, name, gstin, state_code, state_name, address, email, phone, credit_days)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const [name, gstin, sc, sn, city] of list) {
      const id = newId('sup');
      ins.run(id, orgId, name, gstin, sc, sn, city, `${name.toLowerCase().replace(/[^a-z]/g, '')}@example.com`, `+91 9${ri(100000000, 999999999)}`, 30);
      out.push({ id, name, gstin, state_code: sc, state_name: sn });
    }
    return out;
  }

  const c1 = seedCustomers(org1.id, [
    ['Nova Electronics Retail', '27AACCN1122C1Z8', '27', 'Maharashtra', 'Pune, MH'],
    ['Zenith Gadgets LLP', '27AAFZZ3344D1Z1', '27', 'Maharashtra', 'Nashik, MH'],
    ['TechBazaar Karnataka', '29AAGCT5566E1Z4', '29', 'Karnataka', 'Bengaluru, KA'],
    ['Gujarat Circuit Co', '24AAGCG7788F1Z7', '24', 'Gujarat', 'Ahmedabad, GJ'],
    ['Coastal Components', '33AABCC9911G1Z2', '33', 'Tamil Nadu', 'Chennai, TN'],
    ['Sparkle Stores (Retail)', null, '27', 'Maharashtra', 'Thane, MH'],
    ['Direct Hobbyist Sales', null, '27', 'Maharashtra', 'Mumbai, MH'],
    ['Empire Enterprises', '07AAECE2233H1Z5', '07', 'Delhi', 'New Delhi, DL'],
    ['Lucknow Logic Labs', '09AABCL4455J1Z9', '09', 'Uttar Pradesh', 'Lucknow, UP'],
    ['Sunrise Retail Mart', '24AAFFS5566P1ZQ', '24', 'Gujarat', 'Ahmedabad, GJ'],
  ]);
  const s1 = seedSuppliers(org1.id, [
    ['Sharma Electronics & Co', '27AAECS1234M1ZQ', '27', 'Maharashtra', 'Mumbai, MH'],
    ['Maruti Components Ltd', '27AABCM5678N1Z2', '27', 'Maharashtra', 'Thane, MH'],
    ['Southern Circuits Pvt Ltd', '33AAECS4321O1Z6', '33', 'Tamil Nadu', 'Chennai, TN'],
    ['Global Chip Traders', '24AAGCG8899P1Z3', '24', 'Gujarat', 'Surat, GJ'],
    ['PackRight Industries', '27AACCP1122Q1Z7', '27', 'Maharashtra', 'Navi Mumbai, MH'],
    ['North Power Supplies', '07AAECN5544R1Z1', '07', 'Delhi', 'Delhi, DL'],
  ]);

  // ============ INVOICES (org1) ============
  const insInv = db.prepare(
    `INSERT INTO invoices (id, org_id, number, customer_id, customer_name, customer_gstin, issue_date, due_date,
       pos_state_code, pos_state_name, reverse_charge, status, subtotal, discount_total, tax_total, round_off,
       total, amount_paid, notes, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const insItem = db.prepare(
    `INSERT INTO invoice_items (id, invoice_id, product_id, description, hsn_code, unit, qty, unit_price,
       discount_pct, gst_rate, line_net, tax_amount, line_total, sort)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  interface SeededInvoice { id: string; number: string; total: number; customer: Party; date: string; interState: boolean }

  function seedInvoice(
    orgId: string,
    number: string,
    cust: Party,
    date: string,
    status: 'DRAFT' | 'SENT' | 'PAID',
    items: SeedItem[],
    creator: string,
    notes?: string,
  ): SeededInvoice {
    const interState = cust.state_code !== (orgs.find((o) => o.id === orgId)?.state_code ?? '27');
    const totals = calcTotals(items, interState);
    const due = addDays(date, cust.state_code ? 30 : 15);
    const id = newId('inv');
    const paid = status === 'PAID' ? totals.total : 0;
    insInv.run(
      id, orgId, number, cust.id, cust.name, cust.gstin, date, due,
      cust.state_code, cust.state_name,
      status, totals.subtotal, totals.discount_total, totals.tax_total, totals.round_off,
      totals.total, paid, notes ?? null, creator,
    );
    items.forEach((it, i) => {
      const r = computeLine({ qty: it.qty, unit_price: it.unit_price, discount_pct: it.discount_pct || 0, gst_rate: it.gst_rate }, interState);
      insItem.run(
        newId('ii'), id, it.product_id, it.description, it.hsn, it.unit, it.qty, it.unit_price,
        it.discount_pct || 0, it.gst_rate, r.taxable, r.tax, round2(r.taxable + r.tax), i,
      );
      if (it.product_id && status !== 'DRAFT') {
        moveStock({ orgId, productId: it.product_id, warehouseId: null, delta: -it.qty, reason: 'SALE', refType: 'INVOICE', refId: id, createdBy: creator });
      }
    });
    if (status !== 'DRAFT') {
      postInvoice(
        { id, org_id: orgId, issue_date: date, number, customer_id: cust.id, subtotal: totals.subtotal, tax_total: totals.tax_total, total: totals.total, created_by: creator },
        items.map((it) => ({ product_id: it.product_id, qty: it.qty, line_net: round2(it.qty * it.unit_price * (1 - (it.discount_pct || 0) / 100)), tax_amount: 0 })),
      );
    }
    return { id, number, total: totals.total, customer: cust, date, interState };
  }

  function invoiceLines(count: number): SeedItem[] {
    const chosen: SeedItem[] = [];
    const used = new Set<string>();
    for (let i = 0; i < count; i++) {
      let p = pick(p1);
      let guard = 0;
      while (used.has(p.sku) && guard++ < 10) p = pick(p1);
      used.add(p.sku);
      const qty = ri(2, 18);
      const hsn = (db.prepare('SELECT hsn_code AS h FROM products WHERE id = ?').get(p.id) as { h: string }).h;
      chosen.push({
        product_id: p.id,
        description: p.name,
        hsn,
        unit: 'PCS',
        qty,
        unit_price: round2(p.sale_price * (1 - ri(0, 6) / 100)),
        gst_rate: p.gst_rate,
        discount_pct: rnd() < 0.3 ? pick([2, 3, 5]) : 0,
      });
    }
    return chosen;
  }

  const invoiceDefs: Array<{ d: number; c: number; st: 'DRAFT' | 'SENT' | 'PAID'; n: number }> = [
    { d: 160, c: 0, st: 'PAID', n: 3 },
    { d: 152, c: 3, st: 'PAID', n: 2 },
    { d: 145, c: 1, st: 'PAID', n: 4 },
    { d: 137, c: 5, st: 'PAID', n: 2 },
    { d: 128, c: 6, st: 'PAID', n: 3 },
    { d: 121, c: 2, st: 'PAID', n: 2 },
    { d: 113, c: 4, st: 'PAID', n: 3 },
    { d: 104, c: 8, st: 'PAID', n: 2 },
    { d: 97, c: 0, st: 'PAID', n: 4 },
    { d: 89, c: 7, st: 'PAID', n: 2 },
    { d: 81, c: 9, st: 'PAID', n: 3 },
    { d: 74, c: 1, st: 'PAID', n: 2 },
    { d: 66, c: 3, st: 'PAID', n: 3 },
    { d: 58, c: 5, st: 'PAID', n: 2 },
    { d: 51, c: 6, st: 'PAID', n: 2 },
    { d: 44, c: 2, st: 'SENT', n: 4 },
    { d: 38, c: 8, st: 'PAID', n: 3 },
    { d: 31, c: 0, st: 'SENT', n: 3 },
    { d: 24, c: 4, st: 'SENT', n: 2 },
    { d: 18, c: 7, st: 'SENT', n: 4 },
    { d: 13, c: 1, st: 'SENT', n: 3 },
    { d: 9, c: 9, st: 'SENT', n: 2 },
    { d: 6, c: 3, st: 'SENT', n: 3 },
    { d: 3, c: 0, st: 'SENT', n: 4 },
    { d: 1, c: 6, st: 'DRAFT', n: 2 },
  ];

  const seededInvoices: SeededInvoice[] = [];
  invoiceDefs.forEach((def, i) => {
    const cust = c1[def.c];
    const date = daysAgo(def.d);
    const number = `INV-26-27-${String(i + 1).padStart(4, '0')}`;
    const inv = seedInvoice(org1.id, number, cust, date, def.st, invoiceLines(def.n), users[0].id);
    seededInvoices.push(inv);
  });

  // Payments for PAID invoices (and one partial)
  const insPay = db.prepare(
    `INSERT INTO payments (id, org_id, direction, party_type, party_id, party_name, invoice_id, amount, mode, ref_no, paid_date, created_by)
     VALUES (?, ?, 'IN', 'CUSTOMER', ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const insUpdInv = db.prepare('UPDATE invoices SET amount_paid = ? WHERE id = ?');
  for (const inv of seededInvoices) {
    const def = invoiceDefs.find((_, i) => seededInvoices[i].id === inv.id)!;
    if (def.st !== 'PAID') continue;
    const payDate = addDays(inv.date, ri(4, 22));
    const mode = pick(['BANK', 'UPI', 'UPI', 'CHEQUE', 'CASH']);
    const pid = newId('pay');
    insPay.run(pid, org1.id, inv.customer.id, inv.customer.name, inv.id, inv.total, mode, `REF${ri(10000, 99999)}`, payDate, users[1].id);
    postPayment({
      id: pid, org_id: org1.id, direction: 'IN', party_type: 'CUSTOMER', party_id: inv.customer.id,
      party_name: inv.customer.name, invoice_id: inv.id, amount: inv.total, mode, paid_date: payDate, created_by: users[1].id,
    });
    insUpdInv.run(inv.total, inv.id);
  }
  // Make one SENT invoice partially paid (older one)
  const partialTarget = seededInvoices.filter((_, i) => invoiceDefs[i].st === 'SENT')[0];
  if (partialTarget) {
    const partAmount = round2(partialTarget.total * 0.4);
    const payDate = addDays(partialTarget.date, 5);
    const pid = newId('pay');
    insPay.run(pid, org1.id, partialTarget.customer.id, partialTarget.customer.name, partialTarget.id, partAmount, 'UPI', `REF${ri(10000, 99999)}`, payDate, users[1].id);
    postPayment({
      id: pid, org_id: org1.id, direction: 'IN', party_type: 'CUSTOMER', party_id: partialTarget.customer.id,
      party_name: partialTarget.customer.name, invoice_id: partialTarget.id, amount: partAmount, mode: 'UPI', paid_date: payDate, created_by: users[1].id,
    });
    insUpdInv.run(partAmount, partialTarget.id);
  }

  // ============ PURCHASES (org1) ============
  const insPur = db.prepare(
    `INSERT INTO purchases (id, org_id, number, supplier_id, supplier_name, supplier_gstin, invoice_date, due_date,
       status, source, ocr_confidence, subtotal, tax_total, round_off, total, amount_paid, notes, raw_text, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const insPItem = db.prepare(
    `INSERT INTO purchase_items (id, purchase_id, product_id, description, hsn_code, unit, qty, unit_price,
       gst_rate, line_net, tax_amount, line_total, sort)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  interface SeededPurchase { id: string; number: string; supplier: Party; date: string; total: number; subtotal: number; tax: number }

  function purchaseLines(count: number): SeedItem[] {
    const chosen: SeedItem[] = [];
    const used = new Set<string>();
    for (let i = 0; i < count; i++) {
      let p = pick(p1);
      let guard = 0;
      while (used.has(p.sku) && guard++ < 10) p = pick(p1);
      used.add(p.sku);
      const hsn = (db.prepare('SELECT hsn_code AS h FROM products WHERE id = ?').get(p.id) as { h: string }).h;
      chosen.push({
        product_id: p.id,
        description: p.name,
        hsn,
        unit: 'PCS',
        qty: ri(10, 60),
        unit_price: round2(p.purchase_price * (1 + (ri(-3, 5) / 100))),
        gst_rate: p.gst_rate,
      });
    }
    return chosen;
  }

  function seedPurchase(sup: Party, date: string, items: SeedItem[], source: 'MANUAL' | 'OCR', conf: number | null, creator: string): SeededPurchase {
    const interState = sup.state_code !== org1.state_code;
    const totals = calcTotals(items, interState);
    const number = `PUR-26-27-${String(
      (db.prepare('SELECT COUNT(*) c FROM purchases WHERE org_id = ?').get(org1.id) as { c: number }).c + 1,
    ).padStart(4, '0')}`;
    const id = newId('pur');
    insPur.run(
      id, org1.id, number, sup.id, sup.name, sup.gstin, date, addDays(date, 30),
      'RECEIVED', source, conf, totals.subtotal, totals.tax_total, totals.round_off, totals.total, 0,
      source === 'OCR' ? 'Captured via AI invoice OCR' : null, source === 'OCR' ? 'OCR capture — see extraction review' : null, creator,
    );
    items.forEach((it, i) => {
      const r = computeLine({ qty: it.qty, unit_price: it.unit_price, gst_rate: it.gst_rate }, interState);
      insPItem.run(
        newId('pi'), id, it.product_id, it.description, it.hsn, it.unit, it.qty, it.unit_price,
        it.gst_rate, r.taxable, r.tax, round2(r.taxable + r.tax), i,
      );
      if (it.product_id) {
        moveStock({ orgId: org1.id, productId: it.product_id, warehouseId: null, delta: it.qty, reason: 'PURCHASE', refType: 'PURCHASE', refId: id, createdBy: creator });
      }
    });
    postPurchase(
      { id, org_id: org1.id, invoice_date: date, number, supplier_id: sup.id, supplier_name: sup.name, subtotal: totals.subtotal, tax_total: totals.tax_total, total: totals.total, created_by: creator },
      items.map((it) => ({ product_id: it.product_id, line_net: it.qty * it.unit_price, tax_amount: 0 })),
    );
    return { id, number, supplier: sup, date, total: totals.total, subtotal: totals.subtotal, tax: totals.tax_total };
  }

  const purchaseDefs: Array<{ d: number; s: number; n: number; ocr?: boolean }> = [
    { d: 155, s: 0, n: 3 },
    { d: 141, s: 3, n: 2 },
    { d: 126, s: 1, n: 3 },
    { d: 110, s: 4, n: 2 },
    { d: 95, s: 2, n: 3 },
    { d: 82, s: 5, n: 2 },
    { d: 70, s: 0, n: 2, ocr: true },
    { d: 57, s: 3, n: 3 },
    { d: 43, s: 1, n: 2 },
    { d: 33, s: 4, n: 2, ocr: true },
    { d: 22, s: 2, n: 3 },
    { d: 14, s: 0, n: 2 },
    { d: 6, s: 5, n: 2, ocr: true },
    { d: 1, s: 1, n: 3 },
  ];
  const seededPurchases: SeededPurchase[] = [];
  for (const def of purchaseDefs) {
    const sup = s1[def.s];
    seededPurchases.push(seedPurchase(sup, daysAgo(def.d), purchaseLines(def.n), def.ocr ? 'OCR' : 'MANUAL', def.ocr ? 0.89 : null, users[1].id));
  }

  // Pay a few purchases
  for (const pur of seededPurchases.slice(0, 6)) {
    const payDate = addDays(pur.date, ri(5, 25));
    const pid = newId('pay');
    db.prepare(
      `INSERT INTO payments (id, org_id, direction, party_type, party_id, party_name, purchase_id, amount, mode, ref_no, paid_date, created_by)
       VALUES (?, ?, 'OUT', 'SUPPLIER', ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(pid, org1.id, pur.supplier.id, pur.supplier.name, pur.id, pur.total, pick(['BANK', 'RTGS', 'UPI']), `PREF${ri(10000, 99999)}`, payDate, users[1].id);
    postPayment({
      id: pid, org_id: org1.id, direction: 'OUT', party_type: 'SUPPLIER', party_id: pur.supplier.id,
      party_name: pur.supplier.name, amount: pur.total, mode: 'BANK', paid_date: payDate, created_by: users[1].id,
    });
    db.prepare('UPDATE purchases SET amount_paid = ?, status = ? WHERE id = ?').run(pur.total, 'PAID', pur.id);
  }

  // ============ GSTR-2B RECORDS (with deliberate reconciliation issues) ============
  const ins2b = db.prepare(
    `INSERT INTO gstr2b_records (id, org_id, period, supplier_gstin, supplier_name, invoice_no, invoice_date,
       taxable_value, cgst, sgst, igst, total_tax)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  let mismatchInjected = false;
  for (const pur of seededPurchases) {
    const period = pur.date.slice(0, 7);
    const gstin = pur.supplier.gstin || '';
    const interState = pur.supplier.state_code !== org1.state_code;
    let tax = pur.tax;
    // Inject one amount mismatch (supplier filed different tax)
    if (!mismatchInjected && pur.date < daysAgo(40) && pur.date > daysAgo(70)) {
      tax = round2(pur.tax - 150);
      mismatchInjected = true;
      ins2b.run(newId('g2b'), org1.id, period, gstin, pur.supplier.name, pur.number, pur.date,
        pur.subtotal, interState ? 0 : round2(tax / 2), interState ? 0 : round2(tax / 2), interState ? round2(tax) : 0, round2(tax));
      continue;
    }
    // Two purchases never appear in 2B (supplier didn't file) — skip oldest-but-one recent
    if (pur.number === seededPurchases[seededPurchases.length - 2].number) continue;
    if (pur.number === seededPurchases[5].number) continue;
    ins2b.run(newId('g2b'), org1.id, period, gstin, pur.supplier.name, pur.number, pur.date,
      pur.subtotal, interState ? 0 : round2(pur.tax / 2), interState ? 0 : round2(pur.tax / 2), interState ? round2(pur.tax) : 0, round2(pur.tax));
  }
  // One 2B record with no matching book entry
  ins2b.run(newId('g2b'), org1.id, daysAgo(20).slice(0, 7), '27AABCM5678N1Z2', 'Maruti Components Ltd',
    'MC/25-26/9911', daysAgo(18), 42500, 3825, 3825, 0, 7650);

  // GST filings history (last 2 periods filed)
  const insFil = db.prepare(
    'INSERT INTO gst_filings (id, org_id, period, kind, status, summary, filed_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  );
  const p1m = (() => { const d = new Date(); d.setMonth(d.getMonth() - 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; })();
  const p2m = (() => { const d = new Date(); d.setMonth(d.getMonth() - 2); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; })();
  insFil.run(newId('fil'), org1.id, p1m, 'GSTR1', 'FILED', null, `${p1m}-11T10:00:00`);
  insFil.run(newId('fil'), org1.id, p1m, 'GSTR3B', 'FILED', null, `${p1m}-20T10:00:00`);
  insFil.run(newId('fil'), org1.id, p2m, 'GSTR1', 'FILED', null, `${p2m}-11T10:00:00`);
  insFil.run(newId('fil'), org1.id, p2m, 'GSTR3B', 'FILED', null, `${p2m}-20T10:00:00`);
  insFil.run(newId('fil'), org1.id, now.slice(0, 7), 'GSTR1', 'DRAFT', null, null);

  // ============ SMALLER DATASETS FOR CLIENT ORGS ============
  function quickInvoices(orgId: string, products: Array<{ id: string; name: string; hsn: string; gst_rate: number; sale_price: number }>, customersList: Party[], creator: string) {
    const insI = db.prepare(
      `INSERT INTO invoices (id, org_id, number, customer_id, customer_name, customer_gstin, issue_date, due_date,
        pos_state_code, pos_state_name, reverse_charge, status, subtotal, discount_total, tax_total, round_off, total, amount_paid, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insIt = db.prepare(
      `INSERT INTO invoice_items (id, invoice_id, product_id, description, hsn_code, unit, qty, unit_price,
        discount_pct, gst_rate, line_net, tax_amount, line_total, sort)
       VALUES (?, ?, ?, ?, ?, 'PCS', ?, ?, 0, ?, ?, ?, ?, 0)`,
    );
    let n = 1;
    for (let i = 0; i < 8; i++) {
      const cust = customersList[i % customersList.length];
      const date = daysAgo(120 - i * 13);
      const p = products[i % products.length];
      const qty = ri(4, 25);
      const interState = cust.state_code !== (orgs.find((o) => o.id === orgId)!.state_code);
      const r = computeLine({ qty, unit_price: p.sale_price, gst_rate: p.gst_rate }, interState);
      const total = Math.round(r.taxable + r.tax);
      const status = i < 5 ? 'PAID' : 'SENT';
      const id = newId('inv');
      const number = `INV-26-27-${String(n++).padStart(4, '0')}`;
      insI.run(id, orgId, number, cust.id, cust.name, cust.gstin, date, addDays(date, 30),
        cust.state_code, cust.state_name, status, r.taxable, 0, r.tax, round2(total - (r.taxable + r.tax)),
        total, status === 'PAID' ? total : 0, creator);
      insIt.run(newId('ii'), id, p.id, p.name, p.hsn, qty, p.sale_price, p.gst_rate, r.taxable, r.tax, round2(r.taxable + r.tax));
      postInvoice({ id, org_id: orgId, issue_date: date, number, customer_id: cust.id, subtotal: r.taxable, tax_total: r.tax, total, created_by: creator },
        [{ product_id: p.id, qty, line_net: r.taxable, tax_amount: r.tax }]);
      moveStock({ orgId, productId: p.id, warehouseId: null, delta: -qty, reason: 'SALE', refType: 'INVOICE', refId: id, createdBy: creator });
      if (status === 'PAID') {
        const pid = newId('pay');
        db.prepare(
          `INSERT INTO payments (id, org_id, direction, party_type, party_id, party_name, invoice_id, amount, mode, ref_no, paid_date, created_by)
           VALUES (?, ?, 'IN', 'CUSTOMER', ?, ?, ?, ?, 'BANK', ?, ?, ?)`,
        ).run(pid, orgId, cust.id, cust.name, id, total, `REF${ri(10000, 99999)}`, addDays(date, 10), creator);
        postPayment({ id: pid, org_id: orgId, direction: 'IN', party_type: 'CUSTOMER', party_id: cust.id, party_name: cust.name, invoice_id: id, amount: total, mode: 'BANK', paid_date: addDays(date, 10), created_by: creator });
      }
    }
  }

  function quickPurchases(orgId: string, products: Array<{ id: string; name: string; hsn: string; gst_rate: number; purchase_price: number }>, suppliersList: Party[], creator: string) {
    const orgState = orgs.find((o) => o.id === orgId)!.state_code;
    let n = 1;
    for (let i = 0; i < 5; i++) {
      const sup = suppliersList[i % suppliersList.length];
      const date = daysAgo(100 - i * 17);
      const p = products[i % products.length];
      const qty = ri(20, 80);
      const interState = sup.state_code !== orgState;
      const r = computeLine({ qty, unit_price: p.purchase_price, gst_rate: p.gst_rate }, interState);
      const total = Math.round(r.taxable + r.tax);
      const id = newId('pur');
      const number = `PUR-26-27-${String(n++).padStart(4, '0')}`;
      db.prepare(
        `INSERT INTO purchases (id, org_id, number, supplier_id, supplier_name, supplier_gstin, invoice_date, due_date,
          status, source, subtotal, tax_total, round_off, total, amount_paid, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'RECEIVED', 'MANUAL', ?, ?, ?, ?, 0, ?)`,
      ).run(id, orgId, number, sup.id, sup.name, sup.gstin, date, addDays(date, 30), r.taxable, r.tax, round2(total - (r.taxable + r.tax)), total, creator);
      db.prepare(
        `INSERT INTO purchase_items (id, purchase_id, product_id, description, hsn_code, unit, qty, unit_price,
          gst_rate, line_net, tax_amount, line_total, sort)
         VALUES (?, ?, ?, ?, ?, 'PCS', ?, ?, ?, ?, ?, ?, 0)`,
      ).run(newId('pi'), id, p.id, p.name, p.hsn, qty, p.purchase_price, p.gst_rate, r.taxable, r.tax, round2(r.taxable + r.tax));
      moveStock({ orgId, productId: p.id, warehouseId: null, delta: qty, reason: 'PURCHASE', refType: 'PURCHASE', refId: id, createdBy: creator });
      postPurchase({ id, org_id: orgId, invoice_date: date, number, supplier_id: sup.id, supplier_name: sup.name, subtotal: r.taxable, tax_total: r.tax, total, created_by: creator },
        [{ product_id: p.id, line_net: r.taxable, tax_amount: r.tax }]);
      // 2B record for ~70%
      if (i % 3 !== 2) {
        db.prepare(
          `INSERT INTO gstr2b_records (id, org_id, period, supplier_gstin, supplier_name, invoice_no, invoice_date,
            taxable_value, cgst, sgst, igst, total_tax) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(newId('g2b'), orgId, date.slice(0, 7), sup.gstin || '', sup.name, number, date,
          r.taxable, interState ? 0 : round2(r.tax / 2), interState ? 0 : round2(r.tax / 2), interState ? round2(r.tax) : 0, r.tax);
      }
    }
  }

  const c2 = seedCustomers(org2.id, [
    ['Ahmedabad Grocers Co-op', '24AAGCA1122R1Z8', '24', 'Gujarat', 'Ahmedabad, GJ'],
    ['Riverfront Supermart', '24AABCR3344S1Z2', '24', 'Gujarat', 'Vadodara, GJ'],
    ['Surat Snack House', null, '24', 'Gujarat', 'Surat, GJ'],
    ['Rajkot Retail Hub', '24AAGCR5566T1Z5', '24', 'Gujarat', 'Rajkot, GJ'],
  ]);
  const s2 = seedSuppliers(org2.id, [
    ['Gujarat FMCG Distributors', '24AAGCG7788U1Z9', '24', 'Gujarat', 'Ahmedabad, GJ'],
    ['Patel Agro Foods', '24AABCP9911V1Z3', '24', 'Gujarat', 'Anand, GJ'],
    ['Marathon Beverages', '27AABCM2233W1Z6', '27', 'Maharashtra', 'Mumbai, MH'],
  ]);
  quickInvoices(org2.id, p2, c2, users[4].id);
  quickPurchases(org2.id, p2, s2, users[4].id);

  const c3 = seedCustomers(org3.id, [
    ['Bengaluru Electric Co', '29AAGCB1122X1Z4', '29', 'Karnataka', 'Bengaluru, KA'],
    ['Mysore Home Stores', '29AABCM3344Y1Z7', '29', 'Karnataka', 'Mysuru, KA'],
    ['Hubli Hardware Hub', null, '29', 'Karnataka', 'Hubballi, KA'],
  ]);
  const s3 = seedSuppliers(org3.id, [
    ['Southern Power Corp', '33AABCS5566Z1Z1', '33', 'Tamil Nadu', 'Coimbatore, TN'],
    ['Deccan Metal Works', '29AABCD7788A1Z5', '29', 'Karnataka', 'Bengaluru, KA'],
    ['LightHouse Electricals', '36AABCL9911B1Z8', '36', 'Telangana', 'Hyderabad, TS'],
  ]);
  quickInvoices(org3.id, p3, c3, users[3].id);
  quickPurchases(org3.id, p3, s3, users[3].id);

  // ============ EXPENSES (rent, salaries — keeps P&L realistic) ============
  function monthlyExpense(orgId: string, code: string, amount: number, memo: string, months: number, day = 5) {
    const acct = accountByCode(orgId, code);
    const bank = accountByCode(orgId, '1010');
    // Post for the last `months` full months, plus the current month if its due day passed.
    const today = new Date();
    const offsets: number[] = [];
    for (let m = months; m >= 1; m--) offsets.push(m);
    if (today.getDate() >= day) offsets.unshift(0);
    for (const m of offsets) {
      postJournal({
        orgId,
        date: monthsAgo(m, day),
        memo,
        refType: 'MANUAL',
        lines: [
          { accountId: acct.id, debit: amount },
          { accountId: bank.id, credit: amount },
        ],
      });
    }
  }
  monthlyExpense(org1.id, '5100', 45000, 'Office & warehouse rent', 6);
  monthlyExpense(org1.id, '5200', 105000, 'Salaries & wages', 6, 7);
  monthlyExpense(org1.id, '5300', 18000, 'Marketing & digital ads', 6, 12);
  monthlyExpense(org1.id, '5400', 7500, 'Professional & audit fees', 6, 15);
  monthlyExpense(org1.id, '5500', 2400, 'Bank charges', 6, 28);
  monthlyExpense(org2.id, '5100', 24000, 'Shop rent', 6);
  monthlyExpense(org2.id, '5200', 38000, 'Staff salaries', 6, 7);
  monthlyExpense(org3.id, '5100', 30000, 'Godown rent', 6);
  monthlyExpense(org3.id, '5200', 52000, 'Staff salaries', 6, 7);

  // ============ PROFESSIONAL CONSOLE TASKS ============
  const insTask = db.prepare(
    `INSERT INTO tasks (id, org_id, title, description, kind, priority, status, due_date, assigned_to, created_by, client_contact)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const ca = users[3];
  const tasks: Array<[string, string, string, string, 'LOW'|'MEDIUM'|'HIGH'|'URGENT', 'OPEN'|'IN_PROGRESS'|'BLOCKED'|'DONE', number]> = [
    [org1.id, 'File GSTR-1 for current period', 'Verify B2B invoices, chase missing supplier invoices, then file.', 'GST_FILING', 'HIGH', 'IN_PROGRESS', 4],
    [org1.id, 'ITC reconciliation — resolve 3 mismatches', 'Maruti Components invoice amount differs; 2 invoices missing in 2B.', 'ITC_RECON', 'URGENT', 'OPEN', 8],
    [org1.id, 'Monthly bookkeeping close — last month', 'Reconcile bank statement, categorise expenses, review journal.', 'BOOKKEEPING', 'MEDIUM', 'OPEN', 12],
    [org1.id, 'Advance tax working for Q3', 'Compute projected liability and advise on instalment.', 'COMPLIANCE', 'HIGH', 'OPEN', 18],
    [org1.id, 'Reimbursements & expense policy review', 'Client asked for guidance on employee reimbursements.', 'ADVISORY', 'LOW', 'DONE', -5],
    [org2.id, 'GSTR-3B filing', 'Outward supplies and ITC summary review before filing.', 'GST_FILING', 'HIGH', 'OPEN', 9],
    [org2.id, 'Supplier GSTIN validation drive', 'Two suppliers have inactive GSTINs — request updated certificates.', 'ITC_RECON', 'MEDIUM', 'BLOCKED', 15],
    [org3.id, 'Annual maintenance contract billing setup', 'Design recurring invoice workflow for AMC customers.', 'ADVISORY', 'MEDIUM', 'OPEN', 20],
    [org3.id, 'Reconcile pending ITC of ₹42k', 'Invoice in 2B not booked by client — share details for entry.', 'ITC_RECON', 'HIGH', 'IN_PROGRESS', 6],
  ];
  for (const [orgId, title, desc, kind, prio, status, dueOffset] of tasks) {
    insTask.run(newId('tsk'), orgId, title, desc, kind, prio, status, daysAgo(-dueOffset), ca.id, ca.id, null);
  }

  // ============ AUDIT TRAIL ============
  writeAudit({ orgId: org1.id, userId: users[0].id, userName: users[0].name, action: 'LOGIN', entity: 'session', details: { ip: 'demo' } });
  writeAudit({ orgId: org1.id, userId: users[1].id, userName: users[1].name, action: 'INVOICE_CREATED', entity: 'invoice', details: { count: seededInvoices.length } });
  writeAudit({ orgId: org1.id, userId: users[3].id, userName: users[3].name, action: 'ITC_RECONCILIATION_RUN', entity: 'gst' });
  writeAudit({ orgId: org1.id, userId: users[1].id, userName: users[1].name, action: 'OCR_PURCHASE_CAPTURED', entity: 'purchase' });
  writeAudit({ orgId: org2.id, userId: users[4].id, userName: users[4].name, action: 'LOGIN', entity: 'session' });

  // Sanity: books must balance
  const tb = db.prepare(
    `SELECT COALESCE(SUM(jl.debit),0) d, COALESCE(SUM(jl.credit),0) c FROM journal_lines jl
     JOIN journal_entries je ON je.id = jl.entry_id`,
  ).get() as { d: number; c: number };
  if (Math.abs(tb.d - tb.c) > 0.05) {
    throw new Error(`Seed produced unbalanced books: Dr ${tb.d} vs Cr ${tb.c}`);
  }

  console.log(
    `[seed] ✓ ${users.length} users, ${orgs.length} orgs, ` +
    `${(db.prepare('SELECT COUNT(*) c FROM invoices').get() as { c: number }).c} invoices, ` +
    `${(db.prepare('SELECT COUNT(*) c FROM purchases').get() as { c: number }).c} purchases, ` +
    `${(db.prepare('SELECT COUNT(*) c FROM journal_entries').get() as { c: number }).c} journal entries — books balanced.`,
  );
}
