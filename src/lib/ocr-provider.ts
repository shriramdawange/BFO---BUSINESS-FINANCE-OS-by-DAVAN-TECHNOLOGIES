import { GST_RATES } from './gst';
import type { OcrResult, OcrLineItem } from './ocr';

export class OcrProviderError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = 'OcrProviderError';
    this.status = status;
  }
}

type ProviderField = { value: string | number; confidence?: number };

function clampConfidence(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : fallback;
}

function readField(fields: Record<string, unknown>, key: string, numeric = false): ProviderField {
  const raw = fields[key];
  const item = raw && typeof raw === 'object' ? raw as Record<string, unknown> : { value: raw };
  const rawValue = item.value ?? '';
  if (numeric) {
    const value = rawValue === '' || rawValue === null ? 0 : Number(rawValue);
    if (!Number.isFinite(value) || value < 0) {
      throw new OcrProviderError('OCR provider returned an invalid ' + key + ' value');
    }
    return { value, confidence: clampConfidence(item.confidence, 0.5) };
  }
  return {
    value: String(rawValue).trim().slice(0, 500),
    confidence: clampConfidence(item.confidence, 0.5),
  };
}

/**
 * Calls the configured document-extraction service.
 * Contract: POST multipart/form-data with a "file" field. The service must
 * return a JSON object containing fields, items, confidence, raw_text and
 * optional warnings. Vendor-specific OCR/vision SDKs stay outside the core app.
 */
export async function extractInvoiceFile(file: File): Promise<OcrResult> {
  const endpoint = process.env.BFO_OCR_ENDPOINT?.trim();
  if (!endpoint) {
    throw new OcrProviderError(
      'Document OCR is not configured. Set BFO_OCR_ENDPOINT to your authenticated OCR service.',
      503,
    );
  }

  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new OcrProviderError('BFO_OCR_ENDPOINT must be a valid URL', 500);
  }
  if (process.env.NODE_ENV === 'production' && url.protocol !== 'https:') {
    throw new OcrProviderError('Production OCR endpoints must use HTTPS', 500);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new OcrProviderError('OCR endpoint must use HTTP or HTTPS', 500);
  }

  const form = new FormData();
  form.append('file', file, file.name || 'invoice-upload');
  const headers = new Headers({ accept: 'application/json' });
  const apiKey = process.env.BFO_OCR_API_KEY?.trim();
  if (apiKey) headers.set('authorization', 'Bearer ' + apiKey);

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers,
      body: form,
      signal: AbortSignal.timeout(60_000),
      cache: 'no-store',
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'TimeoutError') {
      throw new OcrProviderError('The OCR service timed out. Try again or use a smaller document.', 504);
    }
    throw new OcrProviderError('The OCR service could not be reached', 502);
  }

  if (!response.ok) {
    throw new OcrProviderError(
      response.status === 429
        ? 'The OCR service is rate-limited. Try again shortly.'
        : response.status >= 500
          ? 'The OCR service is temporarily unavailable.'
          : 'The OCR service rejected this document.',
      response.status === 429 ? 429 : 502,
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new OcrProviderError('The OCR service returned invalid JSON');
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new OcrProviderError('The OCR service response must be a JSON object');
  }

  const body = payload as Record<string, unknown>;
  const fields = body.fields;
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) {
    throw new OcrProviderError('OCR response is missing the required fields object');
  }
  const fieldMap = fields as Record<string, unknown>;
  const supplier_name = readField(fieldMap, 'supplier_name');
  const supplier_gstin = readField(fieldMap, 'supplier_gstin');
  const invoice_no = readField(fieldMap, 'invoice_no');
  const invoice_date = readField(fieldMap, 'invoice_date');
  const subtotal = readField(fieldMap, 'subtotal', true);
  const tax_total = readField(fieldMap, 'tax_total', true);
  const total = readField(fieldMap, 'total', true);

  const rawItems = Array.isArray(body.items) ? body.items : [];
  if (rawItems.length > 500) throw new OcrProviderError('OCR response contains too many line items');
  const items: OcrLineItem[] = rawItems.map((raw, index) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new OcrProviderError('OCR line item ' + (index + 1) + ' is invalid');
    }
    const line = raw as Record<string, unknown>;
    const qty = Number(line.qty);
    const unit_price = Number(line.unit_price);
    const gst_rate = Number(line.gst_rate);
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new OcrProviderError('OCR line item ' + (index + 1) + ' has an invalid quantity');
    }
    if (!Number.isFinite(unit_price) || unit_price < 0) {
      throw new OcrProviderError('OCR line item ' + (index + 1) + ' has an invalid unit price');
    }
    if (!GST_RATES.includes(gst_rate)) {
      throw new OcrProviderError('OCR line item ' + (index + 1) + ' has an unsupported GST rate');
    }
    return {
      description: String(line.description ?? '').trim().slice(0, 300),
      hsn_code: line.hsn_code ? String(line.hsn_code).trim().slice(0, 16) : null,
      qty,
      unit: String(line.unit ?? 'PCS').trim().slice(0, 12) || 'PCS',
      unit_price,
      gst_rate,
      confidence: clampConfidence(line.confidence, 0.5),
    };
  });
  if (items.some((item) => !item.description)) {
    throw new OcrProviderError('OCR returned a line item without a description');
  }

  const warnings = Array.isArray(body.warnings)
    ? body.warnings.map((warning) => String(warning).slice(0, 300)).slice(0, 30)
    : [];
  const subtotalValue = Number(subtotal.value);
  const taxValue = Number(tax_total.value);
  const totalValue = Number(total.value);
  if (Math.abs((subtotalValue + taxValue) - totalValue) > 1) {
    warnings.push('Extracted subtotal plus tax does not equal the extracted invoice total. Verify before posting.');
  }
  if (!supplier_gstin.value) warnings.push('Supplier GSTIN was not detected. Verify it manually.');
  if (!invoice_no.value) warnings.push('Invoice number was not detected. Verify it manually.');
  if (!invoice_date.value) warnings.push('Invoice date was not detected. Verify it manually.');
  if (!items.length) warnings.push('No line items were extracted. Add them manually before posting.');

  const confidence = clampConfidence(body.confidence, 0.5);
  return {
    mode: 'parsed',
    filename: file.name || null,
    confidence,
    fields: {
      supplier_name: { value: String(supplier_name.value), confidence: supplier_name.confidence ?? 0 },
      supplier_gstin: { value: String(supplier_gstin.value), confidence: supplier_gstin.confidence ?? 0 },
      invoice_no: { value: String(invoice_no.value), confidence: invoice_no.confidence ?? 0 },
      invoice_date: { value: String(invoice_date.value), confidence: invoice_date.confidence ?? 0 },
      subtotal: { value: subtotalValue, confidence: subtotal.confidence ?? 0 },
      tax_total: { value: taxValue, confidence: tax_total.confidence ?? 0 },
      total: { value: totalValue, confidence: total.confidence ?? 0 },
    },
    items,
    raw_text: String(body.raw_text ?? '').slice(0, 200_000),
    warnings,
  };
}
