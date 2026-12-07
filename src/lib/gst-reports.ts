import { db } from './db';
import { round2, periodBounds, periodLabel } from './format';
import { isValidGstin } from './gst';

// ---------- GSTR-1 (outward supplies summary) ----------

export interface Gstr1Row {
  id: string;
  number: string;
  date: string;
  customer_name: string;
  gstin: string | null;
  place_of_supply: string;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  total: number;
  type: 'B2B' | 'B2C' | 'SEZ' | 'EXPORT';
}

export interface Gstr1Summary {
  period: string;
  periodLabel: string;
  rows: Gstr1Row[];
  b2b: { count: number; taxable: number; cgst: number; sgst: number; igst: number; invoice_value: number };
  b2c: { count: number; taxable: number; cgst: number; sgst: number; igst: number; invoice_value: number };
  totals: { count: number; taxable: number; cgst: number; sgst: number; igst: number; invoice_value: number };
}

export function gstr1(orgId: string, period: string): Gstr1Summary {
  const b = periodBounds(period);
  const invoices = db
    .prepare(
      `SELECT * FROM invoices
       WHERE org_id = ? AND issue_date BETWEEN ? AND ? AND status IN ('SENT','PAID','PARTIAL')
       ORDER BY issue_date, number`,
    )
    .all(orgId, b.from, b.to) as Array<{
    id: string;
    number: string;
    issue_date: string;
    customer_name: string;
    customer_gstin: string | null;
    pos_state_code: string | null;
    subtotal: number;
    tax_total: number;
    total: number;
    reverse_charge: number;
  }>;

  const rows: Gstr1Row[] = invoices.map((inv) => {
    // Split tax by inter-state determination
    const inter = inv.pos_state_code && inv.pos_state_code !== orgStateCode(orgId);
    const lineTax = round2(inv.tax_total);
    const cgst = round2(lineTax / 2);
    const split = inter
      ? { cgst: 0, sgst: 0, igst: lineTax }
      : { cgst, sgst: round2(lineTax - cgst), igst: 0 };
    const hasGstin = isValidGstin(inv.customer_gstin);
    const type: Gstr1Row['type'] = hasGstin ? 'B2B' : 'B2C';
    return {
      id: inv.id,
      number: inv.number,
      date: inv.issue_date,
      customer_name: inv.customer_name,
      gstin: inv.customer_gstin,
      place_of_supply: inv.pos_state_code || orgStateCode(orgId),
      taxable: round2(inv.subtotal),
      ...split,
      total: round2(inv.total),
      type,
    };
  });

  const sum = (rs: Gstr1Row[]) =>
    rs.reduce(
      (acc, r) => ({
        count: acc.count + 1,
        taxable: round2(acc.taxable + r.taxable),
        cgst: round2(acc.cgst + r.cgst),
        sgst: round2(acc.sgst + r.sgst),
        igst: round2(acc.igst + r.igst),
        invoice_value: round2(acc.invoice_value + r.total),
      }),
      { count: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, invoice_value: 0 },
    );

  const b2bRows = rows.filter((r) => r.type === 'B2B');
  const b2cRows = rows.filter((r) => r.type !== 'B2B');
  return {
    period,
    periodLabel: periodLabel(period),
    rows,
    b2b: sum(b2bRows),
    b2c: sum(b2cRows),
    totals: sum(rows),
  };
}

function orgStateCode(orgId: string): string {
  const o = db.prepare('SELECT state_code FROM organizations WHERE id = ?').get(orgId) as
    | { state_code: string }
    | undefined;
  return o?.state_code || '27';
}

// ---------- GSTR-3B (summary return) ----------

export interface Gstr3BSummary {
  period: string;
  periodLabel: string;
  outward: {
    taxable: number;
    cgst: number;
    sgst: number;
    igst: number;
    exempt: number;
  };
  inward: {
    taxable: number;
    cgst: number;
    sgst: number;
    igst: number;
    purchaseTaxRecorded: number;
  };
  payable: {
    cgst: number;
    sgst: number;
    igst: number;
    total: number;
    itcOffset: number;
    cashPayable: number;
  };
  itcReversed: number;
  warnings: string[];
}

export function gstr3b(orgId: string, period: string): Gstr3BSummary {
  const g1 = gstr1(orgId, period);
  const b = periodBounds(period);
  const inward = db
    .prepare(
      `SELECT COALESCE(SUM(subtotal),0) taxable, COALESCE(SUM(tax_total),0) tax
       FROM purchases WHERE org_id = ? AND invoice_date BETWEEN ? AND ? AND status != 'CANCELLED'`,
    )
    .get(orgId, b.from, b.to) as { taxable: number; tax: number };

  // Approximate ITC split: same-state purchases contribute CGST+SGST, others IGST.
  const sameStateTax = db
    .prepare(
      `SELECT COALESCE(SUM(p.tax_total),0) tax FROM purchases p
       LEFT JOIN suppliers s ON s.id = p.supplier_id
       WHERE p.org_id = ? AND p.invoice_date BETWEEN ? AND ? AND p.status != 'CANCELLED'
         AND COALESCE(s.state_code, ?) = ?`,
    )
    .get(orgId, b.from, b.to, orgStateCode(orgId), orgStateCode(orgId)) as { tax: number };
  const igstItc = round2(Math.max(0, inward.tax - sameStateTax.tax));
  const cgstItc = round2((inward.tax - igstItc) / 2);
  const sgstItc = round2(inward.tax - igstItc - cgstItc);

  const outCgst = g1.totals.cgst;
  const outSgst = g1.totals.sgst;
  const outIgst = g1.totals.igst;
  const itcTotal = round2(inward.tax);

  const payableCgst = round2(Math.max(0, outCgst - cgstItc));
  const payableSgst = round2(Math.max(0, outSgst - sgstItc));
  const payableIgst = round2(Math.max(0, outIgst - igstItc));
  const grossPayable = round2(outCgst + outSgst + outIgst);
  const itcOffset = round2(grossPayable - (payableCgst + payableSgst + payableIgst));

  return {
    period,
    periodLabel: periodLabel(period),
    outward: {
      taxable: g1.totals.taxable,
      cgst: outCgst,
      sgst: outSgst,
      igst: outIgst,
      exempt: 0,
    },
    inward: {
      taxable: round2(inward.taxable),
      cgst: cgstItc,
      sgst: sgstItc,
      igst: igstItc,
      purchaseTaxRecorded: itcTotal,
    },
    payable: {
      cgst: payableCgst,
      sgst: payableSgst,
      igst: payableIgst,
      total: round2(payableCgst + payableSgst + payableIgst),
      itcOffset,
      cashPayable: round2(payableCgst + payableSgst + payableIgst),
    },
    itcReversed: 0,
    warnings: [
      'This is an indicative calculation from recorded purchases, not a determination of eligible input tax credit.',
      'Blocked credits, reversals, supplier compliance conditions, amendments and statutory utilisation order are not modelled.',
      'Review the source invoices and GSTR-2B and have a qualified GST professional verify the return before filing.',
    ],
  };
}

// ---------- ITC Reconciliation (books vs GSTR-2B) ----------

export type ItcStatus =
  | 'MATCHED'
  | 'AMOUNT_MISMATCH'
  | 'IN_BOOKS_NOT_2B'
  | 'IN_2B_NOT_BOOKS';

export interface ItcRow {
  status: ItcStatus;
  invoice_no: string;
  invoice_date: string;
  supplier_name: string;
  supplier_gstin: string;
  books_tax: number;
  gstr2b_tax: number;
  diff: number;
  taxable_books: number;
  taxable_2b: number;
}

export interface ItcReport {
  period: string;
  periodLabel: string;
  rows: ItcRow[];
  matched: { count: number; amount: number };
  mismatched: { count: number; amount: number };
  onlyBooks: { count: number; amount: number };
  only2b: { count: number; amount: number };
  score: number; // 0-100
  totalItcBooks: number;
  totalItc2b: number;
}

function norm(s: string): string {
  return (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function itcReconciliation(orgId: string, period: string): ItcReport {
  const b = periodBounds(period);
  const purchases = db
    .prepare(
      `SELECT p.number, p.invoice_date, p.supplier_name, p.supplier_gstin, p.subtotal, p.tax_total
       FROM purchases p
       WHERE p.org_id = ? AND p.invoice_date BETWEEN ? AND ? AND p.status != 'CANCELLED'`,
    )
    .all(orgId, b.from, b.to) as Array<{
    number: string;
    invoice_date: string;
    supplier_name: string;
    supplier_gstin: string | null;
    subtotal: number;
    tax_total: number;
  }>;
  const records2b = db
    .prepare(
      `SELECT invoice_no, invoice_date, supplier_name, supplier_gstin, taxable_value, total_tax
       FROM gstr2b_records WHERE org_id = ? AND period = ?`,
    )
    .all(orgId, period) as Array<{
    invoice_no: string;
    invoice_date: string;
    supplier_name: string;
    supplier_gstin: string;
    taxable_value: number;
    total_tax: number;
  }>;

  const used2b = new Set<number>();
  const rows: ItcRow[] = [];

  for (const p of purchases) {
    const key = norm(p.number);
    const idx = records2b.findIndex(
      (r, i) => !used2b.has(i) && norm(r.invoice_no) === key && norm(r.supplier_gstin) === norm(p.supplier_gstin || ''),
    );
    if (idx >= 0) {
      used2b.add(idx);
      const r = records2b[idx];
      const booksTax = round2(p.tax_total);
      const r2bTax = round2(r.total_tax);
      const taxableBooks = round2(p.subtotal);
      const taxable2b = round2(r.taxable_value);
      const taxMatches = Math.abs(booksTax - r2bTax) < 0.5;
      const taxableMatches = Math.abs(taxableBooks - taxable2b) < 0.5;
      const status: ItcStatus = taxMatches && taxableMatches ? 'MATCHED' : 'AMOUNT_MISMATCH';
      rows.push({
        status,
        invoice_no: p.number,
        invoice_date: p.invoice_date,
        supplier_name: p.supplier_name,
        supplier_gstin: p.supplier_gstin || '',
        books_tax: booksTax,
        gstr2b_tax: r2bTax,
        diff: round2(booksTax - r2bTax),
        taxable_books: taxableBooks,
        taxable_2b: taxable2b,
      });
    } else {
      rows.push({
        status: 'IN_BOOKS_NOT_2B',
        invoice_no: p.number,
        invoice_date: p.invoice_date,
        supplier_name: p.supplier_name,
        supplier_gstin: p.supplier_gstin || '',
        books_tax: round2(p.tax_total),
        gstr2b_tax: 0,
        diff: round2(p.tax_total),
        taxable_books: round2(p.subtotal),
        taxable_2b: 0,
      });
    }
  }

  records2b.forEach((r, i) => {
    if (used2b.has(i)) return;
    rows.push({
      status: 'IN_2B_NOT_BOOKS',
      invoice_no: r.invoice_no,
      invoice_date: r.invoice_date,
      supplier_name: r.supplier_name || '',
      supplier_gstin: r.supplier_gstin,
      books_tax: 0,
      gstr2b_tax: round2(r.total_tax),
      diff: round2(-r.total_tax),
      taxable_books: 0,
      taxable_2b: round2(r.taxable_value),
    });
  });

  rows.sort((a, b2) => (a.status === 'MATCHED' ? 0 : 1) - (b2.status === 'MATCHED' ? 0 : 1) || a.invoice_no.localeCompare(b2.invoice_no));

  const pick = (s: ItcStatus) => rows.filter((r) => r.status === s);
  const agg = (rs: ItcRow[]) => ({
    count: rs.length,
    amount: round2(rs.reduce((x, r) => x + Math.abs(r.books_tax || r.gstr2b_tax), 0)),
  });
  const matched = pick('MATCHED');
  const mismatched = pick('AMOUNT_MISMATCH');
  const onlyBooks = pick('IN_BOOKS_NOT_2B');
  const only2b = pick('IN_2B_NOT_BOOKS');
  const score = rows.length ? Math.round((matched.length / rows.length) * 100) : 100;

  return {
    period,
    periodLabel: periodLabel(period),
    rows,
    matched: agg(matched),
    mismatched: agg(mismatched),
    onlyBooks: agg(onlyBooks),
    only2b: agg(only2b),
    score,
    totalItcBooks: round2(rows.reduce((s, r) => s + r.books_tax, 0)),
    totalItc2b: round2(rows.reduce((s, r) => s + r.gstr2b_tax, 0)),
  };
}

// ---------- Filings ----------

export interface FilingRow {
  id: string;
  period: string;
  kind: string;
  status: string;
  filed_at: string | null;
}

export function listFilings(orgId: string, limit = 12): FilingRow[] {
  return db
    .prepare(
      `SELECT id, period, kind, status, filed_at FROM gst_filings
       WHERE org_id = ? ORDER BY period DESC, kind LIMIT ?`,
    )
    .all(orgId, limit) as unknown as FilingRow[];
}

export function upsertFiling(
  orgId: string,
  period: string,
  kind: 'GSTR1' | 'GSTR3B',
  status: string,
  summary: unknown,
  filedBy?: string | null,
): void {
  const existing = db
    .prepare('SELECT id FROM gst_filings WHERE org_id = ? AND period = ? AND kind = ?')
    .get(orgId, period, kind) as { id: string } | undefined;
  const now = new Date().toISOString();
  if (existing) {
    db.prepare(
      `UPDATE gst_filings SET status = ?, summary = ?, filed_at = ?, filed_by = ?
       WHERE id = ?`,
    ).run(status, JSON.stringify(summary ?? null), status === 'FILED' ? now : null, filedBy ?? null, existing.id);
  } else {
    db.prepare(
      `INSERT INTO gst_filings (id, org_id, period, kind, status, summary, filed_at, filed_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      `fil_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`,
      orgId,
      period,
      kind,
      status,
      JSON.stringify(summary ?? null),
      status === 'FILED' ? now : null,
      filedBy ?? null,
    );
  }
}
