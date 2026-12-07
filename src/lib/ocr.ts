/**
 * Purchase invoice OCR / smart extraction.
 *
 * Real text extraction pipeline for .txt/.csv/.json uploads and pasted text:
 * regex + heuristic parsing of Indian GST invoice layouts. Images and PDFs are
 * accepted for the review workflow and returned with a clearly flagged
 * simulated extraction (demo mode) that the user edits before posting —
 * no third-party AI keys required for the hackathon build.
 */

export interface OcrLineItem {
  description: string;
  hsn_code: string | null;
  qty: number;
  unit: string;
  unit_price: number;
  gst_rate: number;
  confidence: number;
}

export interface OcrResult {
  mode: 'parsed' | 'simulated';
  filename: string | null;
  confidence: number;
  fields: {
    supplier_name: { value: string; confidence: number };
    supplier_gstin: { value: string; confidence: number };
    invoice_no: { value: string; confidence: number };
    invoice_date: { value: string; confidence: number }; // ISO
    subtotal: { value: number; confidence: number };
    tax_total: { value: number; confidence: number };
    total: { value: number; confidence: number };
  };
  items: OcrLineItem[];
  raw_text: string;
  warnings: string[];
}

const GSTIN_RE = /\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/g;
const INV_NO_RE =
  /\b(?:invoice|bill|inv)\s*(?:no\.?|number|#)\s*[:\-]?\s*([A-Za-z0-9][A-Za-z0-9\-\/]{2,24})/i;
const DATE_RES = [
  /\b(?:date|invoice date|dt)\s*[:\-]?\s*(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/i,
  /\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})\b/,
  /\b(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})\b/,
];
const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
  may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9,
  sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11,
  dec: 12, december: 12,
};
const GST_RATE_RE = /\b(\d{1,2}(?:\.\d+)?)\s*%/g;
const TOTAL_RE =
  /\b(?:grand\s+total|total\s+amount\s+payable|net\s+payable|total\s+tax\s+invoice\s+value|total\s+amount|total)\s*[:\-]?\s*(?:inr|rs\.?|₹)?\s*([\d,]+(?:\.\d{1,2})?)\b/i;
const SUBTOTAL_RE =
  /\b(?:taxable\s+value|total\s+taxable|subtotal|sub\s*total|amount\s+before\s+tax)\s*[:\-]?\s*(?:inr|rs\.?|₹)?\s*([\d,]+(?:\.\d{1,2})?)\b/i;
const TAX_RE =
  /\b(?:total\s+tax|total\s+gst|gst\s+amount|tax\s+amount|total\s+tax\s+amount)\s*[:\-]?\s*(?:inr|rs\.?|₹)?\s*([\d,]+(?:\.\d{1,2})?)\b/i;

function parseAmount(s: string): number {
  return parseFloat(s.replace(/,/g, ''));
}

function toISO(d: number, m: number, y: number): string {
  if (y < 100) y += 2000;
  // Indian invoice convention is DD-MM-YYYY; swap only when the second
  // component cannot be a month and the first can.
  if (m > 12 && d <= 12) [d, m] = [m, d];
  if (m < 1 || m > 12 || d < 1 || d > 31) return '';
  const date = new Date(Date.UTC(y, m - 1, d));
  if (
    date.getUTCFullYear() !== y ||
    date.getUTCMonth() !== m - 1 ||
    date.getUTCDate() !== d
  ) return '';
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function extractDate(text: string): { value: string; confidence: number } {
  for (const re of DATE_RES) {
    const m = text.match(re);
    if (!m) continue;
    if (re === DATE_RES[2]) {
      const mon = MONTHS[m[2].toLowerCase()];
      if (mon) {
        const iso = toISO(1, mon, parseInt(m[3], 10));
        if (iso) {
          const day = String(parseInt(m[1], 10)).padStart(2, '0');
          return { value: `${iso.slice(0, 8)}${day}`, confidence: 0.85 };
        }
      }
      continue;
    }
    const iso = toISO(parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10));
    if (iso) return { value: iso, confidence: 0.92 };
  }
  return { value: '', confidence: 0 };
}

function extractSupplierName(text: string): { value: string; confidence: number } {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  // Look for a line before the GSTIN that looks like a company name
  for (let i = 0; i < Math.min(lines.length, 12); i++) {
    const l = lines[i];
    if (/supplier|seller|vendor|from\s*:?/i.test(l)) {
      const cleaned = l.replace(/supplier|seller|vendor|from\s*:?/gi, '').replace(/[:\-–]/g, '').trim();
      if (cleaned.length > 3) return { value: cleaned, confidence: 0.9 };
    }
    if (GSTIN_RE.test(l)) {
      // company name is usually the non-empty line above
      for (let j = i - 1; j >= 0; j--) {
        const cand = lines[j].replace(/[:\-–]/g, '').trim();
        if (cand.length > 4 && !/invoice|bill|address|gst|phone|email|state/i.test(cand)) {
          GSTIN_RE.lastIndex = 0;
          return { value: cand, confidence: 0.8 };
        }
      }
    }
    GSTIN_RE.lastIndex = 0;
  }
  // Fallback: first meaningful line
  const first = lines.find(
    (l) => l.length > 4 && !/invoice|bill|tax/i.test(l) && !/^[^a-z]*$/i.test(l),
  );
  return { value: first?.slice(0, 60) ?? '', confidence: first ? 0.4 : 0 };
}

/**
 * Line-item heuristics. Supported shapes:
 *   "Widget Pro | HSN 8471 | 10 PCS x 1500.00 | 18% = 2700.00"
 *   "1. Apple iPhone Case 5 499 18 89.82"
 *   CSV: description,hsn,qty,rate,gst
 */
function extractItems(text: string): OcrLineItem[] {
  const items: OcrLineItem[] = [];
  const lines = text.split(/\r?\n/);

  // CSV-style
  const csvLines = lines.filter((l) => (l.match(/,/g) || []).length >= 4);
  if (csvLines.length >= 2) {
    for (const l of csvLines) {
      const cols = l.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
      const qty = parseFloat(cols[2]);
      const rate = parseFloat(cols[3]);
      if (!Number.isFinite(qty) || !Number.isFinite(rate)) continue;
      const gstMatch = cols[4]?.match(/(\d+(?:\.\d+)?)/);
      items.push({
        description: cols[0],
        hsn_code: cols[1] && /\d{4,8}/.test(cols[1]) ? cols[1].match(/\d{4,8}/)![0] : null,
        qty,
        unit: 'PCS',
        unit_price: rate,
        gst_rate: gstMatch ? parseFloat(gstMatch[1]) : 18,
        confidence: 0.8,
      });
    }
    if (items.length) return items;
  }

  for (const raw of lines) {
    const l = raw.trim();
    if (l.length < 8) continue;
    if (/invoice|bill to|ship to|gstin|pan\s|address|phone|email|bank|ifsc|declaration|terms/i.test(l) && !/\d+\s*(pcs|nos|kg|mtr|ltr)\s*[\dx]/i.test(l)) {
      continue;
    }
    // Pattern A: description ... qty x rate ... gst% ... amount
    const a = l.match(
      /^(.+?)\s*[|,\t]\s*(?:HSN[:\s]*)?(\d{4,8})?\s*[|,\t]?\s*(\d+(?:\.\d+)?)\s*([a-z]{1,6})?\s*[x×@]\s*(\d+(?:\.\d+)?)\s*[|,\t]?\s*(\d+(?:\.\d+)?)?\s*%?\s*(?:[|,=\t]\s*(\d+(?:\.\d+)?))?$/i,
    );
    if (a) {
      const qty = parseFloat(a[3]);
      const rate = parseFloat(a[5]);
      if (Number.isFinite(qty) && Number.isFinite(rate) && qty > 0 && rate > 0) {
        items.push({
          description: a[1].replace(/[|,\t]+$/, '').trim(),
          hsn_code: a[2] ?? null,
          qty,
          unit: (a[4] || 'PCS').toUpperCase(),
          unit_price: rate,
          gst_rate: a[6] ? parseFloat(a[6]) : 18,
          confidence: 0.85,
        });
        continue;
      }
    }
    // Pattern B: "desc  qty  rate  gst  amount" (whitespace/pipe separated numeric tail)
    const b = l.match(
      /^(.+?)[|,\t]?\s+(\d+(?:\.\d+)?)\s*[|,\t]?\s+(\d+(?:\.\d+)?)\s*[|,\t]?\s+(\d+(?:\.\d+)?)\s*%?\s*[|,\t]?\s+(\d+(?:\.\d+)?)\s*$/,
    );
    if (b) {
      const qty = parseFloat(b[2]);
      const rate = parseFloat(b[3]);
      const gst = parseFloat(b[4]);
      if (qty > 0 && rate > 0 && gst <= 28 && Number.isFinite(qty)) {
        items.push({
          description: b[1].trim(),
          hsn_code: null,
          qty,
          unit: 'PCS',
          unit_price: rate,
          gst_rate: gst,
          confidence: 0.75,
        });
      }
    }
  }
  return items;
}

export function parseInvoiceText(text: string, filename: string | null = null): OcrResult {
  const warnings: string[] = [];
  const gstins = text.match(GSTIN_RE) || [];
  const gstin = gstins[0] ?? '';

  const invNoM = text.match(INV_NO_RE);
  const invoiceNo = invNoM ? invNoM[1].replace(/[^\w\-/]/g, '') : '';
  const date = extractDate(text);
  const supplier = extractSupplierName(text);

  const subM = text.match(SUBTOTAL_RE);
  const taxM = text.match(TAX_RE);
  const totM = text.match(TOTAL_RE);

  let items = extractItems(text);
  if (items.length === 0) {
    warnings.push('No line items recognised — add items manually before saving.');
  }

  const computedSubtotal = items.reduce((s, i) => s + i.qty * i.unit_price, 0);
  const computedTax = items.reduce(
    (s, i) => s + (i.qty * i.unit_price * i.gst_rate) / 100,
    0,
  );

  const subtotal = subM ? parseAmount(subM[1]) : round2(computedSubtotal);
  const tax_total = taxM ? parseAmount(taxM[1]) : round2(computedTax);
  const total = totM ? parseAmount(totM[1]) : round2(subtotal + tax_total);
  if (items.length && Math.abs(computedSubtotal - subtotal) > 1) {
    warnings.push('Line-item values do not reconcile to the extracted taxable subtotal.');
  }
  if (items.length && Math.abs(computedTax - tax_total) > 1) {
    warnings.push('Line-item GST does not reconcile to the extracted tax total.');
  }
  if (Math.abs((subtotal + tax_total) - total) > 1) {
    warnings.push('Extracted subtotal plus tax does not equal the extracted invoice total.');
  }

  const fieldConfs = [
    supplier.confidence,
    gstin ? 0.95 : 0,
    invoiceNo ? 0.88 : 0,
    date.confidence,
    subM ? 0.9 : computedSubtotal > 0 ? 0.7 : 0,
    taxM ? 0.9 : computedTax > 0 ? 0.7 : 0,
    totM ? 0.92 : subtotal + tax_total > 0 ? 0.7 : 0,
  ];
  const confidence = Math.round(
    (fieldConfs.reduce((s, c) => s + c, 0) / fieldConfs.length) * 100,
  ) / 100;

  if (!gstin) warnings.push('GSTIN not found — verify supplier GSTIN manually.');
  if (!invoiceNo) warnings.push('Invoice number not detected.');
  if (!date.value) warnings.push('Invoice date not detected.');

  return {
    mode: 'parsed',
    filename,
    confidence,
    fields: {
      supplier_name: { value: supplier.value, confidence: supplier.confidence },
      supplier_gstin: { value: gstin, confidence: gstin ? 0.95 : 0 },
      invoice_no: { value: invoiceNo, confidence: invoiceNo ? 0.88 : 0 },
      invoice_date: { value: date.value, confidence: date.confidence },
      subtotal: { value: round2(subtotal), confidence: subM ? 0.9 : 0.7 },
      tax_total: { value: round2(tax_total), confidence: taxM ? 0.9 : 0.7 },
      total: { value: round2(total), confidence: totM ? 0.92 : 0.7 },
    },
    items,
    raw_text: text,
    warnings,
  };
}

/** Simulated extraction for image/PDF uploads (clearly flagged in the UI). */
export function simulatedExtraction(filename: string): OcrResult {
  const sample = `TAX INVOICE
Supplier: Sharma Electricals & Co
GSTIN: 27AAECS1234M1ZQ
Invoice No: SE/24-25/1187
Date: 05-12-2026
Line items:
LED Panel Light 18W | HSN 9405 | 40 PCS x 385.00 | 18% = 27720.00
MCB Double Pole 32A | HSN 8536 | 25 PCS x 240.00 | 18% = 10800.00
Copper Wire 90m | HSN 8544 | 15 ROLL x 1250.00 | 18% = 33750.00
Taxable Value: 31250.00
Total Tax: 5625.00
Grand Total: 36875.00`;
  const result = parseInvoiceText(sample, filename);
  result.mode = 'simulated';
  result.warnings.push(
    'Image/PDF OCR runs in demo mode in this build — fields were pre-extracted. Review and edit before saving.',
  );
  return result;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export const SAMPLE_INVOICE_TEXT = `TAX INVOICE
Sunrise Packaging Pvt Ltd
GSTIN: 24AACCS9876L1Z2
Address: Plot 14, Industrial Estate, Surat, Gujarat
Invoice No: SP/25-26/0421
Date: 02-12-2026
PO: PO-8891

Corrugated Box 12in | HSN 4819 | 500 PCS x 42.50 | 18% = 38250.00
Bubble Roll 500mm | HSN 3921 | 120 ROLL x 310.00 | 18% = 66960.00
Packing Tape 2inch | HSN 3919 | 300 PCS x 55.00 | 18% = 29700.00

Taxable Value: 134910.00
CGST: 12141.90
SGST: 12141.90
Total Tax: 24283.80
Grand Total: 159193.80

Bank: HDFC Bank A/C 50200012345678 IFSC HDFC0000123`;
