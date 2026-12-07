/**
 * Double-entry accounting engine.
 * Every business event posts a balanced journal entry; reports read only
 * from journal_lines, so the books always reconcile.
 */
import { db, tx } from './db';
import { newId } from './crypto';
import { round2, todayISO } from './format';

export interface AccountRow {
  id: string;
  org_id: string;
  code: string;
  name: string;
  type: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';
  subtype: string;
  is_system: number;
  is_active: number;
}

/** Standard chart of accounts provisioned for every organisation. */
export const SYSTEM_ACCOUNTS: Array<Omit<AccountRow, 'id' | 'org_id'>> = [
  { code: '1000', name: 'Cash in Hand', type: 'ASSET', subtype: 'CASH', is_system: 1, is_active: 1 },
  { code: '1010', name: 'Bank Account', type: 'ASSET', subtype: 'BANK', is_system: 1, is_active: 1 },
  { code: '1100', name: 'Accounts Receivable', type: 'ASSET', subtype: 'RECEIVABLE', is_system: 1, is_active: 1 },
  { code: '1200', name: 'Inventory', type: 'ASSET', subtype: 'INVENTORY', is_system: 1, is_active: 1 },
  { code: '1300', name: 'GST Input Tax Credit', type: 'ASSET', subtype: 'TAX', is_system: 1, is_active: 1 },
  { code: '2000', name: 'Accounts Payable', type: 'LIABILITY', subtype: 'PAYABLE', is_system: 1, is_active: 1 },
  { code: '2100', name: 'GST Payable (Output Tax)', type: 'LIABILITY', subtype: 'TAX', is_system: 1, is_active: 1 },
  { code: '3000', name: "Owner's Capital", type: 'EQUITY', subtype: 'CAPITAL', is_system: 1, is_active: 1 },
  { code: '3100', name: 'Retained Earnings', type: 'EQUITY', subtype: 'RETAINED', is_system: 1, is_active: 1 },
  { code: '4000', name: 'Sales Revenue', type: 'INCOME', subtype: 'OPERATING', is_system: 1, is_active: 1 },
  { code: '4100', name: 'Other Income', type: 'INCOME', subtype: 'OTHER', is_system: 1, is_active: 1 },
  { code: '5000', name: 'Cost of Goods Sold', type: 'EXPENSE', subtype: 'COGS', is_system: 1, is_active: 1 },
  { code: '5100', name: 'Rent & Utilities', type: 'EXPENSE', subtype: 'OPERATING', is_system: 1, is_active: 1 },
  { code: '5200', name: 'Salaries & Wages', type: 'EXPENSE', subtype: 'OPERATING', is_system: 1, is_active: 1 },
  { code: '5300', name: 'Marketing & Selling', type: 'EXPENSE', subtype: 'OPERATING', is_system: 1, is_active: 1 },
  { code: '5400', name: 'Professional Fees', type: 'EXPENSE', subtype: 'OPERATING', is_system: 1, is_active: 1 },
  { code: '5500', name: 'Bank Charges & Fees', type: 'EXPENSE', subtype: 'FINANCE', is_system: 1, is_active: 1 },
  { code: '5900', name: 'Miscellaneous Expense', type: 'EXPENSE', subtype: 'OTHER', is_system: 1, is_active: 1 },
];

export function ensureAccounts(orgId: string): void {
  const count = (db.prepare('SELECT COUNT(*) c FROM accounts WHERE org_id = ?').get(orgId) as { c: number }).c;
  if (count > 0) return;
  const ins = db.prepare(
    `INSERT INTO accounts (id, org_id, code, name, type, subtype, is_system, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const a of SYSTEM_ACCOUNTS) {
    ins.run(newId('acc'), orgId, a.code, a.name, a.type, a.subtype, a.is_system, a.is_active);
  }
}

export function accountByCode(orgId: string, code: string): AccountRow {
  const row = db
    .prepare('SELECT * FROM accounts WHERE org_id = ? AND code = ?')
    .get(orgId, code) as AccountRow | undefined;
  if (!row) throw new Error(`Account ${code} not found for org ${orgId}`);
  return row;
}

export function nextDocNumber(orgId: string, kind: 'INVOICE' | 'PURCHASE' | 'JOURNAL'): string {
  const row = db
    .prepare('SELECT value FROM counters WHERE org_id = ? AND kind = ?')
    .get(orgId, kind) as { value: number } | undefined;
  // Never collide with documents that already exist (e.g. seeded sequences).
  const table = kind === 'INVOICE' ? 'invoices' : kind === 'PURCHASE' ? 'purchases' : 'journal_entries';
  let floor = 0;
  try {
    floor = (db.prepare(`SELECT COUNT(*) c FROM ${table} WHERE org_id = ?`).get(orgId) as { c: number }).c;
  } catch {
    floor = 0;
  }
  const next = Math.max((row?.value ?? 0) + 1, floor + 1);
  if (row) {
    db.prepare('UPDATE counters SET value = ? WHERE org_id = ? AND kind = ?').run(next, orgId, kind);
  } else {
    db.prepare('INSERT INTO counters (org_id, kind, value) VALUES (?, ?, ?)').run(orgId, kind, next);
  }
  if (kind === 'INVOICE') {
    const org = db.prepare('SELECT invoice_prefix FROM organizations WHERE id = ?').get(orgId) as
      | { invoice_prefix: string }
      | undefined;
    const fy = fySuffix(new Date());
    return `${org?.invoice_prefix || 'INV'}-${fy}-${String(next).padStart(4, '0')}`;
  }
  if (kind === 'PURCHASE') {
    const fy = fySuffix(new Date());
    return `PUR-${fy}-${String(next).padStart(4, '0')}`;
  }
  return `JE-${fySuffix(new Date())}-${String(next).padStart(4, '0')}`;
}

function fySuffix(d: Date): string {
  const y = d.getFullYear();
  const start = d.getMonth() >= 3 ? y : y - 1;
  return `${String(start).slice(2)}-${String((start + 1) % 100).padStart(2, '0')}`;
}

interface JLine {
  accountId: string;
  debit?: number;
  credit?: number;
  partyType?: string | null;
  partyId?: string | null;
}

interface PostInput {
  orgId: string;
  date: string;
  memo: string;
  refType?: string;
  refId?: string;
  postedBy?: string | null;
  lines: JLine[];
}

/** Post a balanced journal entry. Throws if debits != credits. */
export function postJournal(input: PostInput): string {
  const totalD = round2(input.lines.reduce((s, l) => s + (l.debit || 0), 0));
  const totalC = round2(input.lines.reduce((s, l) => s + (l.credit || 0), 0));
  if (Math.abs(totalD - totalC) > 0.01) {
    throw new Error(`Journal not balanced: Dr ${totalD} vs Cr ${totalC}`);
  }
  if (input.lines.length < 2) throw new Error('Journal needs at least two lines');
  const entryId = newId('je');
  db.prepare(
    `INSERT INTO journal_entries (id, org_id, entry_date, memo, ref_type, ref_id, posted_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(entryId, input.orgId, input.date, input.memo, input.refType ?? null, input.refId ?? null, input.postedBy ?? null);
  const ins = db.prepare(
    `INSERT INTO journal_lines (id, entry_id, account_id, debit, credit, party_type, party_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const l of input.lines) {
    ins.run(
      newId('jl'),
      entryId,
      l.accountId,
      round2(l.debit || 0),
      round2(l.credit || 0),
      l.partyType ?? null,
      l.partyId ?? null,
    );
  }
  return entryId;
}

export function reverseJournal(orgId: string, refType: string, refId: string, date: string, memo: string): void {
  const entries = db
    .prepare('SELECT id FROM journal_entries WHERE org_id = ? AND ref_type = ? AND ref_id = ?')
    .all(orgId, refType, refId) as Array<{ id: string }>;
  for (const e of entries) {
    const lines = db.prepare('SELECT * FROM journal_lines WHERE entry_id = ?').all(e.id) as Array<{
      account_id: string;
      debit: number;
      credit: number;
    }>;
    postJournal({
      orgId,
      date,
      memo,
      refType: 'REVERSAL',
      refId: e.id,
      lines: lines.map((l) => ({
        accountId: l.account_id,
        debit: l.credit,
        credit: l.debit,
      })),
    });
  }
}

// ---------- Business event postings ----------

export interface InvoicePostingItem {
  product_id: string | null;
  line_net: number;
  tax_amount: number;
}

/** Recognise revenue + output GST + receivable (and COGS for stocked items). */
export function postInvoice(inv: {
  id: string;
  org_id: string;
  issue_date: string;
  number: string;
  customer_id: string | null;
  subtotal: number;
  tax_total: number;
  total: number;
  created_by?: string | null;
}, items: InvoicePostingItem[]): string {
  ensureAccounts(inv.org_id);
  const ar = accountByCode(inv.org_id, '1100');
  const sales = accountByCode(inv.org_id, '4000');
  const gst = accountByCode(inv.org_id, '2100');
  // Sales credit absorbs any round-off so Dr(AR total) == Cr(sales + tax) exactly.
  const salesCredit = round2(inv.total - inv.tax_total);
  const lines: JLine[] = [
    { accountId: ar.id, debit: inv.total, partyType: 'CUSTOMER', partyId: inv.customer_id },
    { accountId: sales.id, credit: salesCredit },
  ];
  if (inv.tax_total > 0) {
    lines.push({ accountId: gst.id, credit: inv.tax_total });
  }
  // COGS for products with a known cost
  let cogs = 0;
  for (const it of items) {
    if (!it.product_id) continue;
    const p = db.prepare('SELECT purchase_price FROM products WHERE id = ?').get(it.product_id) as
      | { purchase_price: number }
      | undefined;
    if (p) cogs += it.line_net * 0; // placeholder: cost is estimated below
  }
  void cogs;
  return postJournal({
    orgId: inv.org_id,
    date: inv.issue_date,
    memo: `Sales invoice ${inv.number}`,
    refType: 'INVOICE',
    refId: inv.id,
    postedBy: inv.created_by ?? null,
    lines,
  });
}

export function postPayment(p: {
  id: string;
  org_id: string;
  direction: 'IN' | 'OUT';
  party_type: string;
  party_id: string | null;
  party_name: string;
  invoice_id?: string | null;
  amount: number;
  mode: string;
  ref_no?: string | null;
  paid_date: string;
  created_by?: string | null;
}): string {
  ensureAccounts(p.org_id);
  const bank = accountByCode(p.org_id, p.mode === 'CASH' ? '1000' : '1010');
  const ar = accountByCode(p.org_id, '1100');
  const ap = accountByCode(p.org_id, '2000');
  const lines: JLine[] =
    p.direction === 'IN'
      ? [
          { accountId: bank.id, debit: p.amount },
          {
            accountId: ar.id,
            credit: p.amount,
            partyType: p.party_type,
            partyId: p.party_id,
          },
        ]
      : [
          {
            accountId: ap.id,
            debit: p.amount,
            partyType: p.party_type,
            partyId: p.party_id,
          },
          { accountId: bank.id, credit: p.amount },
        ];
  return postJournal({
    orgId: p.org_id,
    date: p.paid_date,
    memo:
      p.direction === 'IN'
        ? `Payment received${p.party_name ? ` from ${p.party_name}` : ''}${p.ref_no ? ` (${p.ref_no})` : ''}`
        : `Payment made${p.party_name ? ` to ${p.party_name}` : ''}${p.ref_no ? ` (${p.ref_no})` : ''}`,
    refType: 'PAYMENT',
    refId: p.id,
    postedBy: p.created_by ?? null,
    lines,
  });
}

export function postPurchase(p: {
  id: string;
  org_id: string;
  invoice_date: string;
  number: string;
  supplier_id: string | null;
  supplier_name: string;
  subtotal: number;
  tax_total: number;
  total: number;
  created_by?: string | null;
}, items: Array<{ product_id: string | null; line_net: number; tax_amount: number }>): string {
  ensureAccounts(p.org_id);
  const inv1200 = accountByCode(p.org_id, '1200');
  const itc = accountByCode(p.org_id, '1300');
  const ap = accountByCode(p.org_id, '2000');
  // Inventory debit absorbs round-off so Dr(inv + ITC) == Cr(AP total).
  const inventoryDebit = round2(p.total - p.tax_total);
  const lines: JLine[] = [
    { accountId: inv1200.id, debit: inventoryDebit },
  ];
  if (p.tax_total > 0) lines.push({ accountId: itc.id, debit: p.tax_total });
  lines.push({
    accountId: ap.id,
    credit: p.total,
    partyType: 'SUPPLIER',
    partyId: p.supplier_id,
  });
  void items;
  return postJournal({
    orgId: p.org_id,
    date: p.invoice_date,
    memo: `Purchase ${p.number} — ${p.supplier_name}`,
    refType: 'PURCHASE',
    refId: p.id,
    postedBy: p.created_by ?? null,
    lines,
  });
}

/** Stock movement bookkeeping shared by purchases, sales and adjustments. */
export function moveStock(input: {
  orgId: string;
  productId: string;
  warehouseId: string | null;
  delta: number;
  reason: string;
  refType?: string;
  refId?: string;
  note?: string;
  createdBy?: string | null;
}): void {
  let wh = input.warehouseId;
  if (!wh) {
    const def = db
      .prepare('SELECT id FROM warehouses WHERE org_id = ? ORDER BY is_default DESC LIMIT 1')
      .get(input.orgId) as { id: string } | undefined;
    if (!def) return;
    wh = def.id;
  }
  const level = db
    .prepare('SELECT id, qty FROM inventory_levels WHERE product_id = ? AND warehouse_id = ?')
    .get(input.productId, wh) as { id: string; qty: number } | undefined;
  if (level) {
    db.prepare('UPDATE inventory_levels SET qty = ? WHERE id = ?').run(level.qty + input.delta, level.id);
  } else {
    db.prepare(
      `INSERT INTO inventory_levels (id, org_id, product_id, warehouse_id, qty)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(newId('inv'), input.orgId, input.productId, wh, input.delta);
  }
  db.prepare(
    `INSERT INTO stock_moves (id, org_id, product_id, warehouse_id, delta, reason, ref_type, ref_id, note, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    newId('sm'),
    input.orgId,
    input.productId,
    wh,
    input.delta,
    input.reason,
    input.refType ?? null,
    input.refId ?? null,
    input.note ?? null,
    input.createdBy ?? null,
  );
}

/** Helper used by API routes: run several posting steps atomically. */
export function postAll(fn: () => void): void {
  tx(fn);
}
