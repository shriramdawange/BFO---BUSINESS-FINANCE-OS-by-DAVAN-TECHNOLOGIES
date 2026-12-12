import { guard, json, err } from '@/lib/api';
import {
  parseInvoiceText,
  simulatedExtraction,
  aiExtractInvoiceImage,
  SAMPLE_INVOICE_TEXT,
  type OcrResult,
} from '@/lib/ocr';
import { aiEnabled } from '@/lib/ai';
import { checkOcrQuota, bumpOcrUsage } from '@/lib/plans';

export const runtime = 'nodejs';

/**
 * POST /api/ocr
 *  - JSON { text }           → parse pasted invoice text (real extractor)
 *  - JSON { sample: true }   → parse the bundled sample invoice
 *  - multipart file upload   → .txt/.csv/.json parsed for real;
 *                              images → AI vision (OpenRouter) when configured,
 *                              else flagged demo extraction; PDFs → demo mode
 */
export async function POST(req: Request) {
  const ctx = await guard(req, 'purchase:create');
  if (ctx instanceof Response) return ctx;

  // Plan quota: every real extraction counts (sample previews are free).
  const contentType = req.headers.get('content-type') || '';
  const isSample = contentType.includes('application/json') && (await req.clone().json().catch(() => ({})))?.sample;
  if (!isSample) {
    const quotaErr = checkOcrQuota(ctx.orgId);
    if (quotaErr) return err(quotaErr, 402, { code: 'PLAN_QUOTA' });
  }

  if (contentType.includes('application/json')) {
    const body = (await req.json().catch(() => ({}))) as Record<string, any>;
    if (body.sample) return json(parseInvoiceText(SAMPLE_INVOICE_TEXT, 'sample-invoice.txt'));
    const text = String(body.text || '').trim();
    if (!text) return err('No text provided', 422);
    if (text.length > 200_000) return err('Text too large', 422);
    const parsed = parseInvoiceText(text, null);
    bumpOcrUsage(ctx.orgId);
    return json(parsed);
  }

  if (contentType.includes('multipart/form-data')) {
    const form = await req.formData();
    const file = form.get('file');
    const pasted = form.get('text');
    if (typeof pasted === 'string' && pasted.trim()) {
      const parsed = parseInvoiceText(pasted, null);
      bumpOcrUsage(ctx.orgId);
      return json(parsed);
    }
    if (!(file instanceof File)) return err('No file or text provided', 422);
    if (file.size > 5_000_000) return err('File too large (max 5MB)', 422);
    const name = file.name || 'upload';
    const lower = name.toLowerCase();
    if (lower.endsWith('.txt') || lower.endsWith('.csv') || lower.endsWith('.md') || lower.endsWith('.json')) {
      const text = await file.text();
      if (!text.trim()) return err('File is empty', 422);
      const parsed = parseInvoiceText(text, name);
      bumpOcrUsage(ctx.orgId);
      return json(parsed);
    }
    if (/\.(png|jpe?g|webp|bmp|tiff?)$/.test(lower)) {
      // Images → real vision OCR via OpenRouter when configured; otherwise
      // flagged demo extraction so the review workflow still works.
      const buf = Buffer.from(await file.arrayBuffer());
      const mime = file.type || (lower.endsWith('.png') ? 'image/png' : 'image/jpeg');
      const ai = await aiExtractInvoiceImage(name, mime, buf.toString('base64'));
      bumpOcrUsage(ctx.orgId);
      if (ai) return json(ai);
      const sim = simulatedExtraction(name);
      sim.warnings.unshift(
        aiEnabled()
          ? 'AI vision extraction failed upstream — demo extraction shown instead.'
          : 'AI vision OCR needs OPENROUTER_API_KEY in .env.local — demo extraction shown instead.',
      );
      return json(sim);
    }
    if (lower.endsWith('.pdf')) {
      // PDFs stay demo-mode (vision models take images, not PDFs, here).
      const sim = simulatedExtraction(name);
      sim.warnings.unshift('PDF demo mode — export the invoice as an image for AI extraction.');
      bumpOcrUsage(ctx.orgId);
      return json(sim);
    }
    return err('Unsupported file type — use .txt, .csv, .json, .pdf or an image', 422);
  }

  return err('Send JSON {text} or multipart form data', 415);
}

export async function GET() {
  return json({ sample: SAMPLE_INVOICE_TEXT });
}
