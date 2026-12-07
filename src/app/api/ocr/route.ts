import { guard, json, err } from '@/lib/api';
import { parseInvoiceText, simulatedExtraction, SAMPLE_INVOICE_TEXT, type OcrResult } from '@/lib/ocr';

export const runtime = 'nodejs';

/**
 * POST /api/ocr
 *  - JSON { text }           → parse pasted invoice text (real extractor)
 *  - JSON { sample: true }   → parse the bundled sample invoice
 *  - multipart file upload   → .txt/.csv/.json parsed for real;
 *                              images/PDFs return a flagged demo extraction
 */
export async function POST(req: Request) {
  const ctx = await guard(req, 'purchase:create');
  if (ctx instanceof Response) return ctx;

  const contentType = req.headers.get('content-type') || '';

  if (contentType.includes('application/json')) {
    const body = (await req.json().catch(() => ({}))) as Record<string, any>;
    if (body.sample) return json(parseInvoiceText(SAMPLE_INVOICE_TEXT, 'sample-invoice.txt'));
    const text = String(body.text || '').trim();
    if (!text) return err('No text provided', 422);
    if (text.length > 200_000) return err('Text too large', 422);
    return json(parseInvoiceText(text, null));
  }

  if (contentType.includes('multipart/form-data')) {
    const form = await req.formData();
    const file = form.get('file');
    const pasted = form.get('text');
    if (typeof pasted === 'string' && pasted.trim()) {
      return json(parseInvoiceText(pasted, null));
    }
    if (!(file instanceof File)) return err('No file or text provided', 422);
    if (file.size > 5_000_000) return err('File too large (max 5MB)', 422);
    const name = file.name || 'upload';
    const lower = name.toLowerCase();
    if (lower.endsWith('.txt') || lower.endsWith('.csv') || lower.endsWith('.md') || lower.endsWith('.json')) {
      const text = await file.text();
      if (!text.trim()) return err('File is empty', 422);
      return json(parseInvoiceText(text, name));
    }
    if (lower.endsWith('.pdf') || /\.(png|jpe?g|webp|bmp|tiff?)$/.test(lower)) {
      // Demo mode: real on-device OCR needs a vision model; we return a flagged
      // extraction for the review-and-save workflow.
      return json(simulatedExtraction(name));
    }
    return err('Unsupported file type — use .txt, .csv, .json, .pdf or an image', 422);
  }

  return err('Send JSON {text} or multipart form data', 415);
}

export async function GET() {
  return json({ sample: SAMPLE_INVOICE_TEXT });
}
