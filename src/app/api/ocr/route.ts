import { guard, json, err } from '@/lib/api';
import { extractInvoiceFile, OcrProviderError } from '@/lib/ocr-provider';
import { parseInvoiceText, SAMPLE_INVOICE_TEXT } from '@/lib/ocr';

export const runtime = 'nodejs';

/**
 * POST /api/ocr
 *  - JSON { text }           -> parse pasted invoice text
 *  - JSON { sample: true }   -> parse the bundled sample invoice
 *  - multipart file upload  -> text formats use the local parser; PDF/image
 *                              files are sent to the configured OCR provider.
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
      if (pasted.length > 200_000) return err('Text too large (max 200KB)', 422);
      return json(parseInvoiceText(pasted, null));
    }
    if (!(file instanceof File)) return err('No file or text provided', 422);
    if (file.size <= 0) return err('File is empty', 422);
    if (file.size > 10_000_000) return err('File too large (max 10MB)', 422);

    const name = file.name || 'upload';
    const lower = name.toLowerCase();
    if (lower.endsWith('.txt') || lower.endsWith('.csv') || lower.endsWith('.md') || lower.endsWith('.json')) {
      const text = await file.text();
      if (!text.trim()) return err('File is empty', 422);
      if (text.length > 200_000) return err('Text file too large (max 200KB)', 422);
      return json(parseInvoiceText(text, name));
    }

    if (lower.endsWith('.pdf') || /\.(png|jpe?g|webp|bmp|tiff?)$/.test(lower)) {
      try {
        return json(await extractInvoiceFile(file));
      } catch (error) {
        if (error instanceof OcrProviderError) return err(error.message, error.status);
        console.error('[bfo] document extraction failed');
        return err('Document extraction failed. Verify the file or contact the administrator.', 502);
      }
    }
    return err('Unsupported file type — use .txt, .csv, .json, .pdf or an image', 422);
  }

  return err('Send JSON {text} or multipart form data', 415);
}

export async function GET() {
  return json({ sample: SAMPLE_INVOICE_TEXT });
}
