import { guard, json, err, readJson } from '@/lib/api';
import { aiChat, aiEnabled, aiModel, extractJson, buildBooksDigest } from '@/lib/ai';
import { generateInsights, type Insight, type Severity } from '@/lib/insights';
import { writeAudit } from '@/lib/audit';

export const runtime = 'nodejs';

const CATEGORIES = new Set(['CASH', 'SALES', 'PURCHASES', 'GST', 'INVENTORY', 'RISK', 'GROWTH']);
const SEVERITIES = new Set<Severity>(['critical', 'warning', 'info', 'success']);

function normalizeInsight(x: unknown, i: number): Insight | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  const title = String(o.title ?? '').trim().slice(0, 140);
  const body = String(o.body ?? '').trim().slice(0, 500);
  if (!title || !body) return null;
  const category = String(o.category ?? '').toUpperCase();
  const severity = String(o.severity ?? '').toLowerCase();
  return {
    id: `ai-${i + 1}`,
    category: (CATEGORIES.has(category) ? category : 'CASH') as Insight['category'],
    severity: (SEVERITIES.has(severity as Severity) ? severity : 'info') as Severity,
    title,
    body,
    metric: o.metric ? String(o.metric).slice(0, 60) : undefined,
    action: o.action ? String(o.action).slice(0, 160) : undefined,
  };
}

/**
 * POST /api/insights/generate — on-demand LLM analysis of the live books.
 * Returns 400 AI_DISABLED when no key is configured (UI shows setup hint).
 */
export async function POST(req: Request) {
  const ctx = await guard(req, 'insights:view');
  if (ctx instanceof Response) return ctx;
  if (!aiEnabled()) {
    return err('AI is not configured — set OPENROUTER_API_KEY in .env.local and restart the server.', 400, {
      code: 'AI_DISABLED',
    });
  }

  const digest = buildBooksDigest(ctx.orgId);
  const baseline = generateInsights(ctx.orgId)
    .slice(0, 6)
    .map((i) => ({ category: i.category, severity: i.severity, title: i.title, body: i.body }));

  const system = [
    'You are the senior finance analyst inside BFO, a GST-aware business finance OS for Indian SMEs.',
    'You receive a JSON digest of the company’s live books plus a few rule-based signals already computed.',
    'Produce 4 to 6 NEW, actionable insights the rules engine would not state as clearly.',
    'Return ONLY a JSON object: {"insights":[{"category":"CASH|SALES|PURCHASES|GST|INVENTORY|RISK|GROWTH","severity":"critical|warning|info|success","title":"…","body":"≤45 words citing real numbers from the digest","metric":"short metric label","action":"one concrete next step"}]}',
    'Rules: use only numbers present in the digest; format money as ₹ with Indian grouping; every insight must be distinct; if books are healthy use info/success, flag critical/warning only when the data supports it; no markdown, no commentary outside JSON.',
  ].join('\n');

  const user = `BOOKS DIGEST:\n${digest}\n\nRULE-BASED BASELINE (do not repeat these verbatim):\n${JSON.stringify(baseline)}\n\nReturn the JSON object now.`;

  const r = await aiChat({
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    maxTokens: 1600,
    temperature: 0.5,
    timeoutMs: 60_000,
  });
  if (!r.ok) return err(r.error, 502, { code: 'AI_UPSTREAM' });

  const parsed = extractJson<{ insights?: unknown[] }>(r.content);
  const list = (parsed?.insights ?? [])
    .map((x, i) => normalizeInsight(x, i))
    .filter((x): x is Insight => x !== null)
    .slice(0, 6);
  if (!list.length) return err('Model returned no usable insights — try again.', 502, { code: 'AI_BAD_OUTPUT' });

  writeAudit({
    orgId: ctx.orgId,
    userId: ctx.auth.user.id,
    userName: ctx.auth.user.name,
    action: 'ai.insights.generate',
    entity: 'insights',
    details: { model: r.model, count: list.length },
  });

  return json({ insights: list, model: r.model, generated_at: new Date().toISOString() });
}
