/**
 * OpenRouter AI client — server-side only.
 *
 * One API key (https://openrouter.ai/keys) unlocks many models. The key is
 * read from OPENROUTER_API_KEY and never leaves the server. Every feature
 * degrades gracefully when the key or the upstream call is unavailable:
 * rule-based insights, demo OCR and clear error messages keep the app usable.
 *
 * Env:
 *   OPENROUTER_API_KEY  sk-or-… (required for AI features)
 *   OPENROUTER_MODEL    any chat model id (default openai/gpt-4o-mini)
 */
import { db } from './db';
import { round2, todayISO, daysAgo } from './format';

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const DEFAULT_MODEL = 'openai/gpt-4o-mini';

export function aiModel(): string {
  return process.env.OPENROUTER_MODEL?.trim() || DEFAULT_MODEL;
}

export function aiEnabled(): boolean {
  return !!process.env.OPENROUTER_API_KEY?.trim();
}

export interface AiMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AiImage {
  mimeType: string;
  /** raw base64 (no data: prefix) */
  data: string;
}

export type AiResult =
  | { ok: true; content: string; model: string }
  | { ok: false; error: string };

/**
 * Chat completion via OpenRouter. Never throws — failures come back as
 * `{ ok: false, error }` so routes can fall back or return a clean 502.
 */
export async function aiChat(opts: {
  messages: AiMessage[];
  /** Attached to the last user message (vision models). */
  images?: AiImage[];
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
}): Promise<AiResult> {
  const key = process.env.OPENROUTER_API_KEY?.trim();
  if (!key) return { ok: false, error: 'OPENROUTER_API_KEY is not set' };

  const model = aiModel();
  // Wire format: content may be a string or multimodal parts.
  const messages: Array<{ role: string; content: unknown }> = opts.messages.map((m) => ({
    role: m.role,
    content: m.content,
  }));

  if (opts.images?.length) {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'user') {
        const text = String(messages[i].content ?? '');
        messages[i].content = [
          { type: 'text', text },
          ...opts.images.map((img) => ({
            type: 'image_url',
            image_url: { url: `data:${img.mimeType};base64,${img.data}` },
          })),
        ];
        break;
      }
    }
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 45_000);
  try {
    const res = await fetch(OPENROUTER_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        'X-Title': 'BFO Business Finance OS',
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: opts.temperature ?? 0.4,
        max_tokens: opts.maxTokens ?? 1024,
      }),
      signal: ctrl.signal,
    });

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      let msg = `OpenRouter request failed (${res.status})`;
      try {
        const parsed = JSON.parse(body) as { error?: { message?: string } };
        if (parsed?.error?.message) msg = parsed.error.message;
      } catch {
        /* keep default message */
      }
      return { ok: false, error: msg };
    }

    const data = (await res.json()) as {
      model?: string;
      choices?: Array<{ message?: { content?: unknown } }>;
    };
    const raw = data?.choices?.[0]?.message?.content;
    const content =
      typeof raw === 'string'
        ? raw
        : Array.isArray(raw)
          ? raw.map((p: { text?: string }) => p?.text ?? '').join('')
          : '';
    if (!content.trim()) return { ok: false, error: 'Model returned an empty response' };
    return { ok: true, content, model: data.model || model };
  } catch (e) {
    const err = e as Error;
    return {
      ok: false,
      error: err.name === 'AbortError' ? 'AI request timed out' : `AI request failed: ${err.message}`,
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Lenient JSON extraction: tolerates ```json fences and surrounding prose. */
export function extractJson<T>(raw: string): T | null {
  let s = raw.trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(s.slice(start, end + 1)) as T;
  } catch {
    return null;
  }
}

/**
 * Compact digest of the org's books — the grounding context sent to the
 * model so answers and insights cite real numbers only.
 */
export function buildBooksDigest(orgId: string): string {
  const today = todayISO();
  const org = db
    .prepare('SELECT name, gstin, state_name FROM organizations WHERE id = ?')
    .get(orgId) as { name: string; gstin: string | null; state_name: string } | undefined;

  const k = db
    .prepare(
      `SELECT
        (SELECT COALESCE(SUM(total),0) FROM invoices WHERE org_id = ? AND issue_date >= ? AND status != 'CANCELLED') AS revenue_30,
        (SELECT COALESCE(SUM(total),0) FROM invoices WHERE org_id = ? AND status != 'CANCELLED') AS revenue_lifetime,
        (SELECT COALESCE(SUM(total - amount_paid),0) FROM invoices WHERE org_id = ? AND status IN ('SENT','PARTIAL')) AS receivables,
        (SELECT COALESCE(SUM(total - amount_paid),0) FROM purchases WHERE org_id = ? AND status = 'RECEIVED') AS payables,
        (SELECT COUNT(*) FROM invoices WHERE org_id = ? AND status IN ('SENT','PARTIAL') AND due_date < ?) AS overdue_count,
        (SELECT COALESCE(SUM(total - amount_paid),0) FROM invoices WHERE org_id = ? AND status IN ('SENT','PARTIAL') AND due_date < ?) AS overdue_amount,
        (SELECT COUNT(*) FROM invoices WHERE org_id = ? AND status = 'DRAFT') AS drafts`,
    )
    .get(orgId, daysAgo(30), orgId, orgId, orgId, orgId, today, orgId, today, orgId) as Record<
    string,
    number
  >;

  const cash = db
    .prepare(
      `SELECT COALESCE((SELECT SUM(jl.debit - jl.credit) FROM journal_lines jl
        JOIN journal_entries je ON je.id = jl.entry_id
        JOIN accounts a ON a.id = jl.account_id
        WHERE je.org_id = ? AND a.code IN ('1000','1010')), 0) AS cash`,
    )
    .get(orgId) as { cash: number };

  const gst = db
    .prepare(
      `SELECT
        (SELECT COALESCE(SUM(tax_total),0) FROM invoices WHERE org_id = ? AND substr(issue_date,1,7) = ? AND status IN ('SENT','PAID','PARTIAL')) AS output,
        (SELECT COALESCE(SUM(tax_total),0) FROM purchases WHERE org_id = ? AND substr(invoice_date,1,7) = ? AND status != 'CANCELLED') AS input`,
    )
    .get(orgId, today.slice(0, 7), orgId, today.slice(0, 7)) as { output: number; input: number };

  const overdue = db
    .prepare(
      `SELECT number, customer_name, total - amount_paid AS due, due_date
       FROM invoices WHERE org_id = ? AND status IN ('SENT','PARTIAL') AND due_date IS NOT NULL AND due_date < ?
       ORDER BY due_date LIMIT 5`,
    )
    .all(orgId, today) as Array<Record<string, unknown>>;

  const topCustomers = db
    .prepare(
      `SELECT customer_name, SUM(total) AS total FROM invoices
       WHERE org_id = ? AND issue_date >= ? AND status != 'CANCELLED'
       GROUP BY customer_name ORDER BY total DESC LIMIT 5`,
    )
    .all(orgId, daysAgo(90)) as Array<Record<string, unknown>>;

  const lowStock = db
    .prepare(
      `SELECT p.name, p.reorder_level, COALESCE(SUM(il.qty),0) AS stock
       FROM products p LEFT JOIN inventory_levels il ON il.product_id = p.id
       WHERE p.org_id = ? AND p.reorder_level > 0
       GROUP BY p.id HAVING stock <= p.reorder_level ORDER BY stock LIMIT 5`,
    )
    .all(orgId) as Array<Record<string, unknown>>;

  const recent = db
    .prepare(
      `SELECT number, customer_name, total, status, issue_date FROM invoices
       WHERE org_id = ? ORDER BY issue_date DESC, rowid DESC LIMIT 5`,
    )
    .all(orgId) as Array<Record<string, unknown>>;

  const gstNet = round2((gst.output || 0) - (gst.input || 0));
  const lines: string[] = [
    `Company: ${org?.name ?? 'Unknown'} | GSTIN: ${org?.gstin ?? 'n/a'} | State: ${org?.state_name ?? 'n/a'} | Date: ${today}`,
    `Cash & bank balance: ₹${round2(cash.cash)}`,
    `Revenue last 30 days: ₹${round2(k.revenue_30)} | Lifetime: ₹${round2(k.revenue_lifetime)} | Draft invoices: ${k.drafts}`,
    `Receivables (open): ₹${round2(k.receivables)} | Overdue: ${k.overdue_count} invoices totaling ₹${round2(k.overdue_amount)}`,
    `Payables (open): ₹${round2(k.payables)}`,
    `GST this month — output (sales tax): ₹${round2(gst.output)} | input credit (ITC): ₹${round2(gst.input)} | net payable: ₹${gstNet}`,
  ];

  const aging = db
    .prepare(
      `SELECT
        SUM(CASE WHEN due_date >= ? THEN total - amount_paid ELSE 0 END) AS current,
        SUM(CASE WHEN due_date < ? AND due_date >= ? THEN total - amount_paid ELSE 0 END) AS d30,
        SUM(CASE WHEN due_date < ? AND due_date >= ? THEN total - amount_paid ELSE 0 END) AS d60,
        SUM(CASE WHEN due_date < ? THEN total - amount_paid ELSE 0 END) AS d90
       FROM invoices WHERE org_id = ? AND status IN ('SENT','PARTIAL') AND due_date IS NOT NULL`,
    )
    .get(
      today,
      today,
      daysAgo(30),
      daysAgo(30),
      daysAgo(60),
      daysAgo(60),
      orgId,
    ) as Record<string, number | null>;

  lines.push(
    `Receivables aging — current: ₹${round2(aging.current || 0)} | 1-30d: ₹${round2(aging.d30 || 0)} | 31-60d: ₹${round2(aging.d60 || 0)} | 60d+: ₹${round2(aging.d90 || 0)}`,
  );

  if (overdue.length) {
    lines.push(
      `Top overdue: ${overdue
        .map((o) => `${o.number} (${o.customer_name}, ₹${o.due}, due ${o.due_date})`)
        .join('; ')}`,
    );
  }
  if (topCustomers.length) {
    lines.push(
      `Top customers (90d): ${topCustomers.map((c) => `${c.customer_name} ₹${c.total}`).join('; ')}`,
    );
  }
  if (lowStock.length) {
    lines.push(
      `Low stock (at/below reorder): ${lowStock
        .map((s) => `${s.name} ${s.stock}/${s.reorder_level}`)
        .join('; ')}`,
    );
  } else {
    lines.push('Low stock: none');
  }
  if (recent.length) {
    lines.push(
      `Recent invoices: ${recent
        .map((r) => `${r.number} ${r.customer_name} ₹${r.total} (${r.status})`)
        .join('; ')}`,
    );
  }

  return lines.join('\n');
}
