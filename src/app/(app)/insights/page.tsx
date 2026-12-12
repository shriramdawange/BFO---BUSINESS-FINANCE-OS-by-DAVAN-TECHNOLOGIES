import { generateInsights, automationSuggestions } from '@/lib/insights';
import { aiEnabled, aiModel } from '@/lib/ai';
import { AiInsightsPanel } from '@/components/ai-insights';
import { getAuth, resolveOrgId } from '@/lib/auth';
import { ensureSeeded } from '@/lib/bootstrap';
import { PageHeader, Card, Badge } from '@/components/ui';
import { Sparkles, Zap, ArrowRight, Brain, Target, ShieldAlert } from 'lucide-react';
import Link from 'next/link';

export const dynamic = 'force-dynamic';

const SEVERITY_META: Record<string, { ring: string; label: string; tone: 'red' | 'amber' | 'blue' | 'green' }> = {
  critical: { ring: 'border-l-rose-500', label: 'Critical', tone: 'red' },
  warning: { ring: 'border-l-amber-500', label: 'Attention', tone: 'amber' },
  info: { ring: 'border-l-sky-500', label: 'Insight', tone: 'blue' },
  success: { ring: 'border-l-emerald-500', label: 'Healthy', tone: 'green' },
};

export default async function InsightsPage() {
  await ensureSeeded();
  const auth = await getAuth();
  if (!auth) return null;
  const orgId = await resolveOrgId(auth, new URL('/insights', 'http://internal'));
  if (!orgId) return null;

  const insights = generateInsights(orgId);
  const automations = automationSuggestions(orgId);

  const counts = insights.reduce(
    (acc, i) => ({ ...acc, [i.severity]: (acc[i.severity] || 0) + 1 }),
    {} as Record<string, number>,
  );

  return (
    <div>
      <PageHeader
        title="AI insights"
        subtitle="Explainable intelligence computed live from your books — receivables, cash, margins, GST position, stock and risk signals. Every insight shows the numbers behind it."
        actions={
          <Badge tone="violet">
            <Brain size={11} /> {insights.length} active signals
          </Badge>
        }
      />

      <div className="mb-5 flex flex-wrap gap-2">
        {(['critical', 'warning', 'info', 'success'] as const).map((s) => (
          <span key={s} className={`rounded-full border px-3 py-1 text-xs font-semibold ${
            s === 'critical' ? 'border-rose-200 bg-rose-50 text-rose-700'
            : s === 'warning' ? 'border-amber-200 bg-amber-50 text-amber-700'
            : s === 'info' ? 'border-sky-200 bg-sky-50 text-sky-700'
            : 'border-emerald-200 bg-emerald-50 text-emerald-700'
          }`}>
            {counts[s] || 0} {SEVERITY_META[s].label}
          </span>
        ))}
      </div>

      <AiInsightsPanel ai={{ enabled: aiEnabled(), model: aiModel() }} />

      <div className="mb-4 flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-ink-400">
        Rule-based signals · computed live
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {insights.map((ins) => {
          const meta = SEVERITY_META[ins.severity] || SEVERITY_META.info;
          return (
            <Card key={ins.id} className={`border-l-4 p-5 ${meta.ring}`}>
              <div className="flex items-start justify-between gap-2">
                <Badge tone={meta.tone}>{meta.label}</Badge>
                <span className="text-[10px] font-bold uppercase tracking-widest text-ink-300">{ins.category}</span>
              </div>
              <h3 className="mt-3 text-sm font-bold leading-snug text-ink-900">{ins.title}</h3>
              <p className="mt-1.5 text-[13px] leading-relaxed text-ink-600">{ins.body}</p>
              {ins.metric ? (
                <p className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-ink-50 px-2.5 py-1.5 text-xs font-bold text-ink-700">
                  <Target size={12} className="text-brand-600" /> {ins.metric}
                </p>
              ) : null}
              {ins.action ? (
                <p className="mt-3 flex items-start gap-1.5 text-xs font-semibold text-brand-700">
                  <ArrowRight size={13} className="mt-0.5 shrink-0" /> {ins.action}
                </p>
              ) : null}
            </Card>
          );
        })}
      </div>

      <div className="mt-8">
        <h2 className="flex items-center gap-2 text-lg font-bold text-ink-900">
          <Zap size={18} className="text-amber-500" /> Workflow automations
        </h2>
        <p className="mt-1 text-sm text-ink-500">
          Suggested rules the platform can run for you — triggered by your live data.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {automations.map((a) => (
            <Card key={a.id} className="flex items-start gap-3 p-4">
              <div className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                a.enabled ? 'bg-brand-100 text-brand-600' : 'bg-ink-100 text-ink-400'
              }`}>
                <Zap size={15} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-bold text-ink-800">{a.title}</p>
                  <Badge tone={a.enabled ? 'green' : 'gray'}>{a.enabled ? 'Ready' : 'Idle'}</Badge>
                </div>
                <p className="mt-0.5 text-xs leading-relaxed text-ink-500">{a.body}</p>
              </div>
            </Card>
          ))}
        </div>
      </div>

      <Card className="mt-8 border-brand-200 bg-gradient-to-r from-brand-50 to-violet-50 p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <ShieldAlert size={20} className="mt-0.5 shrink-0 text-brand-600" />
            <div>
              <p className="text-sm font-bold text-ink-900">Need a human? Your professional console is one click away.</p>
              <p className="text-xs text-ink-600">
                Chartered accountants on the platform can act on these signals — filing, reconciliation and advisory.
              </p>
            </div>
          </div>
          <Link href="/console" className="btn-primary btn-sm">
            Open console <ArrowRight size={14} />
          </Link>
        </div>
      </Card>

      <p className="mt-6 flex items-center gap-1.5 text-xs text-ink-400">
        <Sparkles size={12} className="text-brand-500" />
        Insights recompute on every page load from posted transactions — no sampling, no hallucinated numbers.
      </p>
    </div>
  );
}
