import { guard, json, err, readJson } from '@/lib/api';
import { aiChat, aiEnabled, aiModel, buildBooksDigest } from '@/lib/ai';
import { writeAudit } from '@/lib/audit';
import { db } from '@/lib/db';

export const runtime = 'nodejs';

interface HistoryMsg {
  role: 'user' | 'assistant';
  content: string;
}

/**
 * POST /api/assistant — natural-language Q&A over the org's books.
 * Body: { question: string, history?: [{role, content}] }
 */
export async function POST(req: Request) {
  const ctx = await guard(req, 'insights:view');
  if (ctx instanceof Response) return ctx;
  if (!aiEnabled()) {
    return err('AI is not configured — set OPENROUTER_API_KEY in .env.local and restart the server.', 400, {
      code: 'AI_DISABLED',
    });
  }

  const body = await readJson(req);
  const question = String(body.question ?? '').trim();
  if (!question) return err('Ask a question first', 422);
  if (question.length > 2000) return err('Question too long (max 2000 characters)', 422);

  const history: HistoryMsg[] = Array.isArray(body.history)
    ? body.history
        .slice(-8)
        .map((m: { role?: unknown; content?: unknown }) => ({
          role: m?.role === 'assistant' ? ('assistant' as const) : ('user' as const),
          content: String(m?.content ?? '').slice(0, 3000),
        }))
        .filter((m: HistoryMsg) => m.content.trim())
    : [];

  const org = db
    .prepare('SELECT name, gstin, state_name FROM organizations WHERE id = ?')
    .get(ctx.orgId) as { name: string; gstin: string | null; state_name: string } | undefined;

  const digest = buildBooksDigest(ctx.orgId);

  const system = [
    `You are the AI assistant inside BFO, the business finance OS used by ${org?.name ?? 'the company'} (GSTIN ${org?.gstin ?? 'n/a'}, ${org?.state_name ?? 'India'}).`,
    'Answer questions about their books using ONLY the BOOKS DIGEST below — never invent numbers, invoices or dates.',
    'Style: concise and practical (≤120 words unless the user asks for detail), friendly professional tone.',
    'Money in ₹ with Indian grouping (₹1,37,468). Use correct Indian GST terms: GSTR-3B, GSTR-1, ITC, CGST/SGST/IGST, e-invoice, place of supply, HS N/HSN.',
    'If the digest does not contain the answer, say exactly what data is missing instead of guessing. You may reason over the digest but quote only its numbers.',
    'When relevant, end with one concrete suggested action the user can take in the app.',
  ].join('\n');

  const r = await aiChat({
    messages: [
      { role: 'system', content: `${system}\n\nBOOKS DIGEST:\n${digest}` },
      ...history.map((m) => ({ role: m.role, content: m.content })),
      { role: 'user' as const, content: question },
    ],
    maxTokens: 900,
    temperature: 0.3,
    timeoutMs: 60_000,
  });
  if (!r.ok) return err(r.error, 502, { code: 'AI_UPSTREAM' });

  writeAudit({
    orgId: ctx.orgId,
    userId: ctx.auth.user.id,
    userName: ctx.auth.user.name,
    action: 'ai.assistant.ask',
    entity: 'assistant',
    details: { model: r.model, question: question.slice(0, 120) },
  });

  return json({ answer: r.content.trim(), model: r.model });
}
