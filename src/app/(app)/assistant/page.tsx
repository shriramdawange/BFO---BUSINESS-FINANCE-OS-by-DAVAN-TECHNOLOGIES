'use client';

import { useEffect, useRef, useState } from 'react';
import { PageHeader, Card, Badge } from '@/components/ui';
import { useToast } from '@/components/toast';
import { Bot, Loader2, Send, Sparkles, User } from 'lucide-react';

interface Msg {
  role: 'user' | 'assistant';
  content: string;
}

const SUGGESTIONS = [
  'How much is overdue and who owes the most?',
  "What's my GST payable this month?",
  'Am I low on any stock?',
  'How did revenue compare to recent months?',
  'Which customer should I follow up with first?',
];

const WELCOME: Msg = {
  role: 'assistant',
  content:
    "Namaste! I'm your books assistant. I read a live digest of this workspace's invoices, receivables, GST position and stock — ask me anything about them.",
};

export default function AssistantPage() {
  const { toast } = useToast();
  const [msgs, setMsgs] = useState<Msg[]>([WELCOME]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [model, setModel] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [msgs, busy]);

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    setInput('');
    const history = msgs.slice(1, 8); // drop welcome, cap context
    setMsgs((m) => [...m, { role: 'user', content: q }]);
    setBusy(true);
    try {
      const res = await fetch('/api/assistant', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ question: q, history }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Assistant failed');
      setMsgs((m) => [...m, { role: 'assistant', content: String(data.answer || '') }]);
      if (data.model) setModel(String(data.model));
    } catch (e) {
      toast('error', (e as Error).message);
      // keep the user's question so they can retry
      setMsgs((m) => [...m, { role: 'assistant', content: `⚠️ ${(e as Error).message}` }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <PageHeader
        title="AI Assistant"
        subtitle="Ask questions about your books in plain language — overdue receivables, GST posture, stock, top customers. Answers are grounded in a live digest of this workspace, powered by OpenRouter."
        actions={
          <Badge tone="indigo">
            <Sparkles size={11} /> {model || 'grounded in live books'}
          </Badge>
        }
      />

      <Card className="flex h-[68vh] min-h-[420px] flex-col overflow-hidden">
        {/* Messages */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {msgs.map((m, i) => (
            <div key={i} className={`flex gap-3 ${m.role === 'user' ? 'flex-row-reverse' : ''}`}>
              <span
                className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                  m.role === 'user' ? 'bg-brand-100 text-brand-700' : 'bg-ink-900 text-brand-400'
                }`}
              >
                {m.role === 'user' ? <User size={15} /> : <Bot size={15} />}
              </span>
              <div
                className={`max-w-[80%] whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                  m.role === 'user'
                    ? 'bg-brand-600 text-ink-900'
                    : 'border border-ink-200 bg-ink-50 text-ink-800'
                }`}
              >
                {m.content}
              </div>
            </div>
          ))}
          {busy ? (
            <div className="flex items-center gap-3 pl-11 text-xs text-ink-500">
              <Loader2 size={14} className="animate-spin text-brand-600" />
              Reading your books…
            </div>
          ) : null}
          <div ref={endRef} />
        </div>

        {/* Suggestions (only before first question) */}
        {msgs.length <= 1 ? (
          <div className="flex flex-wrap gap-2 border-t border-ink-100 px-5 pt-4">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                onClick={() => ask(s)}
                className="rounded-full border border-ink-200 bg-white px-3 py-1.5 text-xs font-semibold text-ink-600 transition-colors hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700"
              >
                {s}
              </button>
            ))}
          </div>
        ) : null}

        {/* Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            ask(input);
          }}
          className="flex items-center gap-2 border-t border-ink-100 p-4"
        >
          <input
            className="input flex-1"
            placeholder="Ask about overdue invoices, GST dues, stock, margins…"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            maxLength={2000}
            disabled={busy}
          />
          <button type="submit" className="btn-primary shrink-0" disabled={busy || !input.trim()}>
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
            Ask
          </button>
        </form>
      </Card>

      <p className="mt-3 text-[11px] text-ink-400">
        Answers are generated by the model configured in <code className="font-mono">OPENROUTER_MODEL</code> from a
        read-only digest of aggregate book data. Every question is recorded in the audit trail.
      </p>
    </div>
  );
}
