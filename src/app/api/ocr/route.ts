import { guard, json, err } from '@/lib/api';
import {
  parseInvoiceText,
  simulatedExtraction,
  aiExtractInvoiceImage,
  SAMPLE_INVOICE_TEXT,
  type OcrResult,
} from '@/lib/ocr';
import { extractInvoiceFile, OcrProviderError } from '@/lib/ocr-provider';
import { aiEnabled } from '@/lib/ai';
import { checkOcrQuota, bumpOcrUsage } from '@/lib/plans';

export const runtime = 'nodejs';

/**
 * POST /api/ocr
 *  - JSON { text }           → parse pasted invoice text (local rules engine)
 *  - JSON { sample: true }   → parse the bundled sample invoice (quota-free)
 *  - multipart file upload   → text formats parsed locally;
 *                              images → AI vision (OpenRouter) when configured,
 *                              else the external OCR provider (BFO_OCR_ENDPOINT),
 *                              else flagged demo extraction;
 *                              PDFs → external OCR provider, else demo mode.
 *                              Every real extraction counts against the plan quota.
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
      if (pasted.length > 200_000) return err('Text too large (max 200KB)', 422);
      const parsed = parseInvoiceText(pasted, null);
      bumpOcrUsage(ctx.orgId);
      return json(parsed);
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
      const parsed = parseInvoiceText(text, name);
      bumpOcrUsage(ctx.orgId);
      return json(parsed);
    }

    if (lower.endsWith('.pdf') || /\.(png|jpe?g|webp|bmp|tiff?)$/.test(lower)) {
      const isImage = /\.(png|jpe?g|webp|bmp|tiff?)$/.test(lower);
      let result: OcrResult | null = null;
      let backendNote = '';

      // 1) OpenRouter AI vision (images only) — our bundled pipeline.
      if (isImage && aiEnabled()) {
        const buf = Buffer.from(await file.arrayBuffer());
        const mime = file.type || (lower.endsWith('.png') ? 'image/png' : 'image/jpeg');
        result = await aiExtractInvoiceImage(name, mime, buf.toString('base64'));
        if (!result) backendNote = 'AI vision extraction failed upstream. ';
      }

      // 2) Configured external OCR provider (BFO_OCR_ENDPOINT).
      if (!result) {
        try {
          result = await extractInvoiceFile(file);
        } catch (error) {
          if (error instanceof OcrProviderError) {
            if (error.status !== 503) backendNote += `${error.message} `;
          } else {
            console.error('[bfo] document extraction failed');
            backendNote += 'Document extraction failed. ';
          }
        }
      }

      bumpOcrUsage(ctx.orgId);
      if (result) return json(result);

      // 3) Flagged demo extraction so the review workflow never breaks.
      const sim = simulatedExtraction(name);
      if (!backendNote && !aiEnabled()) {
        backendNote = 'No OCR backend configured (set OPENROUTER_API_KEY or BFO_OCR_ENDPOINT). ';
      }
      sim.warnings.unshift(`${backendNote}Demo extraction shown — review every field before posting.`);
      return json(sim);
    }
    return err('Unsupported file type — use .txt, .csv, .json, .pdf or an image', 422);
  }

  return err('Send JSON {text} or multipart form data', 415);
}

export async function GET() {
  return json({ sample: SAMPLE_INVOICE_TEXT });
}
