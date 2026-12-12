'use client';

import { useState } from 'react';
import { useToast } from '@/components/toast';
import { Badge, Card } from '@/components/ui';
import { Sparkles, Loader2, Zap, ArrowRight } from 'lucide-react';
import type { Insight } from '@/lib/insights';

const SEVERITY_RING: Record<string, string> = {
  critical: 'border-l-rose-500',
  warning: 'border-l-amber-500',
  info: 'border-l-sky-500',
  success: 'border-l-emerald-500',
};
const SEVERITY_LABEL: Record<string, { label: string; tone: 'red' | 'amber' | 'blue' | 'green' }> = {
  critical: { label: 'Critical', tone: 'red' },
  warning: { label: 'Attention', tone: 'amber' },
  info: { label: 'Insight', tone: 'blue' },
  success: { label: 'Healthy', tone: 'green' },
};

/**
 * On-demand LLM analysis panel for the AI Insights page.
 * Without OPENROUTER_API_KEY it renders a setup hint instead of the button.
 */
export function AiInsightsPanel({ ai }: { ai: { enabled: boolean; model: string } }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [items, setItems] = useState<Insight[] | null>(null);
  const [model, setModel] = useState('');

  async function generate() {
    setBusy(true);
    try {
      const res = await fetch('/api/insights/generate', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Generation failed');
      setItems(data.insights as Insight[]);
      setModel(String(data.model || ''));
      toast('success', `Generated ${(data.insights as Insight[]).length} AI insights`);
    } catch (e) {
      toast('error', (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!ai.enabled) {
    return (
      <div className="mb-5 flex flex-wrap items-center gap-3 rounded-2xl border border-dashed border-ink-300 bg-white px-4 py-3">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
          <Sparkles size={16} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-ink-800">AI analysis is off</p>
          <p className="text-xs text-ink-500">
            Set <code className="rounded bg-ink-100 px-1 font-mono text-[11px]">OPENROUTER_API_KEY</code> in{' '}
            <code className="rounded bg-ink-100 px-1 font-mono text-[11px]">.env.local</code> and restart to enable
            LLM insights and the AI assistant.
          </p>
        </div>
        <a
          href="https://openrouter.ai/keys"
          target="_blank"
          rel="noreferrer"
          className="btn-ghost btn-sm shrink-0"
        >
          Get a key ↗
        </a>
      </div>
    );
  }

  return (
    <div className="mb-5">
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn-primary" onClick={generate} disabled={busy}>
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
          {busy ? 'Analyzing your books…' : items ? 'Regenerate with AI' : 'Generate insights with AI'}
        </button>
        {items ? (
          <Badge tone="indigo">
            <Zap size={11} /> {model || 'AI'}
          </Badge>
        ) : (
          <span className="text-xs text-ink-500">
            LLM reads a live digest of your books — overdue, GST, stock, margins — and writes 4–6 fresh insights.
          </span>
        )}
      </div>

      {items ? (
        <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {items.map((ins) => {
            const meta = SEVERITY_LABEL[ins.severity] || SEVERITY_LABEL.info;
            return (
              <Card key={ins.id} className={`border-l-4 p-5 ${SEVERITY_RING[ins.severity] || SEVERITY_RING.info}`}>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <Badge tone={meta.tone}>{meta.label}</Badge>
                  <span className="text-[10px] font-bold uppercase tracking-widest text-ink-400">{ins.category}</span>
                </div>
                <h3 className="text-sm font-bold text-ink-900">{ins.title}</h3>
                <p className="mt-1.5 text-[13px] leading-relaxed text-ink-600">{ins.body}</p>
                {ins.action ? (
                  <p className="mt-3 flex items-start gap-1.5 text-xs font-semibold text-brand-700">
                    <ArrowRight size={13} className="mt-0.5 shrink-0" />
                    {ins.action}
                  </p>
                ) : null}
              </Card>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
