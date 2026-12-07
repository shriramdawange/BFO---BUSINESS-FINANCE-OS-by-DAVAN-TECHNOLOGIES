/** GST utilities: state codes, tax splits, GSTIN validation. */

export const STATE_CODES: Record<string, string> = {
  '01': 'Jammu & Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '26': 'Dadra & Nagar Haveli and Daman & Diu',
  '27': 'Maharashtra',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman & Nicobar Islands',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh',
  '97': 'Other Territory',
  '99': 'Centre Jurisdiction',
};

export const GST_RATES = [0, 0.1, 0.25, 1.5, 3, 5, 12, 18, 28];

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

/** Format-level GSTIN validation (state code must be a valid state). */
export function isValidGstin(gstin: string | null | undefined): boolean {
  if (!gstin) return false;
  const g = gstin.toUpperCase().trim();
  if (!GSTIN_RE.test(g)) return false;
  return Object.prototype.hasOwnProperty.call(STATE_CODES, g.slice(0, 2));
}

export function gstinState(gstin: string): { code: string; name: string } | null {
  if (!isValidGstin(gstin)) return null;
  const code = gstin.slice(0, 2);
  return { code, name: STATE_CODES[code] };
}

export interface TaxLine {
  qty: number;
  unit_price: number;
  discount_pct?: number;
  gst_rate: number;
}

export interface TaxSplit {
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  tax: number;
}

/** Compute CGST/SGST vs IGST based on place of supply vs business state. */
export function splitTax(
  taxable: number,
  gstRate: number,
  interState: boolean,
): { cgst: number; sgst: number; igst: number } {
  const tax = round((taxable * gstRate) / 100);
  if (interState) return { cgst: 0, sgst: 0, igst: tax };

  // Calculate one side, then assign the paise remainder to the other.
  // This guarantees CGST + SGST exactly equals the rounded line tax.
  const cgst = round(tax / 2);
  const sgst = round(tax - cgst);
  return { cgst, sgst, igst: 0 };
}

export function computeLine(line: TaxLine, interState: boolean): TaxSplit {
  const qty = Number(line.qty);
  const unitPrice = Number(line.unit_price);
  const discountPct = Number(line.discount_pct ?? 0);
  const gstRate = Number(line.gst_rate);
  if (!Number.isFinite(qty) || qty <= 0) throw new Error('Quantity must be greater than zero');
  if (!Number.isFinite(unitPrice) || unitPrice < 0) throw new Error('Unit price must be a non-negative number');
  if (!Number.isFinite(discountPct) || discountPct < 0 || discountPct > 100) {
    throw new Error('Discount must be between 0 and 100 percent');
  }
  if (!GST_RATES.includes(gstRate)) throw new Error('Unsupported GST rate');

  const gross = qty * unitPrice;
  const discount = (gross * discountPct) / 100;
  const taxable = round(gross - discount);
  const parts = splitTax(taxable, gstRate, interState);
  const tax = round(parts.cgst + parts.sgst + parts.igst);
  return { taxable, ...parts, tax };
}

function round(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** Effective invoice status: overdue is derived, partial derived from amount_paid. */
export function effectiveStatus(inv: {
  status: string;
  total: number;
  amount_paid: number;
  due_date?: string | null;
}): string {
  if (inv.status === 'CANCELLED') return 'CANCELLED';
  if (inv.status === 'DRAFT') return 'DRAFT';
  if (inv.amount_paid >= inv.total - 0.009) return 'PAID';
  const due = inv.due_date;
  if (due && due < new Date().toISOString().slice(0, 10)) return 'OVERDUE';
  if (inv.amount_paid > 0) return 'PARTIAL';
  return 'SENT';
}
