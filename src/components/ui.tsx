'use client';

import React from 'react';
import { X } from 'lucide-react';

export function Badge({ children, tone = 'gray' }: { children: React.ReactNode; tone?: string }) {
  // Traffic-light palette — exact spec tokens (docs/DESIGN-UX-SPEC.md §2)
  const tones: Record<string, string> = {
    gray: 'bg-ink-100 text-ink-700 border-ink-200',
    green: 'bg-[#e9f6f0] text-[#16835d] border-[#cce9dc]',
    red: 'bg-[#feecec] text-[#d92d20] border-[#fecdcd]',
    amber: 'bg-[#fff6e5] text-[#b54708] border-[#fadcbe]',
    blue: 'bg-[#eaf2ff] text-[#175cd3] border-[#cfe0ff]',
    indigo: 'bg-brand-50 text-brand-700 border-brand-200',
    violet: 'bg-violet-50 text-violet-700 border-violet-200',
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${
        tones[tone] || tones.gray
      }`}
    >
      {children}
    </span>
  );
}

const STATUS_TONES: Record<string, string> = {
  DRAFT: 'gray',
  SENT: 'blue',
  PAID: 'green',
  PARTIAL: 'amber',
  OVERDUE: 'red',
  CANCELLED: 'gray',
  RECEIVED: 'blue',
  OPEN: 'gray',
  IN_PROGRESS: 'blue',
  BLOCKED: 'red',
  DONE: 'green',
  FILED: 'green',
  PENDING: 'amber',
  MISMATCH: 'red',
  READY: 'blue',
  MATCHED: 'green',
  AMOUNT_MISMATCH: 'red',
  IN_BOOKS_NOT_2B: 'red',
  IN_2B_NOT_BOOKS: 'violet',
  HEALTHY: 'green',
  ATTENTION: 'amber',
  AT_RISK: 'red',
  ACTIVE: 'green',
  INACTIVE: 'gray',
};

export function StatusBadge({ status }: { status: string }) {
  return <Badge tone={STATUS_TONES[status] || 'gray'}>{String(status).replace(/_/g, ' ')}</Badge>;
}

export function Card({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <div className={`card ${className}`}>{children}</div>;
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink-900">{title}</h1>
        {subtitle ? <p className="mt-1 text-sm text-ink-500 max-w-3xl">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex items-center gap-2 no-print">{actions}</div> : null}
    </div>
  );
}

export function StatCard({
  label,
  value,
  sub,
  tone = 'default',
  icon,
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  tone?: 'default' | 'green' | 'red' | 'amber' | 'brand';
  icon?: React.ReactNode;
}) {
  const toneCls = {
    default: 'text-ink-900',
    green: 'text-[#16835d]',
    red: 'text-[#e5484d]',
    amber: 'text-[#b54708]',
    brand: 'text-brand-600',
  }[tone];
  return (
    <Card className="p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">{label}</p>
          <p className={`mt-1.5 text-xl sm:text-2xl font-bold tabular-nums truncate ${toneCls}`}>{value}</p>
          {sub ? <p className="mt-1 text-xs text-ink-500">{sub}</p> : null}
        </div>
        {icon ? (
          <div className="rounded-lg bg-ink-50 p-2 text-ink-500 shrink-0">{icon}</div>
        ) : null}
      </div>
    </Card>
  );
}

export function Field({
  label,
  children,
  hint,
  error,
  className = '',
}: {
  label: string;
  children: React.ReactNode;
  hint?: string;
  error?: string;
  className?: string;
}) {
  return (
    <div className={className}>
      <label className="label">{label}</label>
      {children}
      {hint && !error ? <p className="mt-1 text-xs text-ink-400">{hint}</p> : null}
      {error ? <p className="mt-1 text-xs text-rose-600">{error}</p> : null}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  wide = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  wide?: boolean;
}) {
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-4 sm:p-8 no-print">
      <div className="fixed inset-0 bg-ink-950/50 backdrop-blur-[2px]" onClick={onClose} />
      <div
        className={`relative z-10 w-full ${wide ? 'max-w-3xl' : 'max-w-lg'} animate-fade-up rounded-2xl bg-white shadow-pop`}
        role="dialog"
        aria-modal="true"
      >
        <div className="flex items-center justify-between border-b border-ink-200 px-5 py-4">
          <h2 className="font-semibold text-ink-900">{title}</h2>
          <button onClick={onClose} className="btn-ghost rounded-lg p-1.5" aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="px-5 py-4">{children}</div>
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  body,
  action,
  icon,
}: {
  title: string;
  body?: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-ink-300 bg-white px-6 py-14 text-center">
      {icon ? <div className="mb-3 text-ink-400">{icon}</div> : null}
      <h3 className="font-semibold text-ink-800">{title}</h3>
      {body ? <p className="mt-1 max-w-md text-sm text-ink-500">{body}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function Tabs({
  tabs,
  active,
  basePath,
}: {
  tabs: Array<{ id: string; label: string }>;
  active: string;
  basePath: string;
}) {
  return (
    <div className="mb-6 flex gap-1 overflow-x-auto border-b border-ink-200 no-print">
      {tabs.map((t) => {
        const isActive = t.id === active;
        return (
          <a
            key={t.id}
            href={t.id === 'overview' ? basePath : `${basePath}?tab=${t.id}`}
            className={`relative whitespace-nowrap px-4 py-2.5 text-sm font-semibold transition-colors ${
              isActive ? 'text-brand-700' : 'text-ink-500 hover:text-ink-800'
            }`}
          >
            {t.label}
            {isActive ? (
              <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-brand-600" />
            ) : null}
          </a>
        );
      })}
    </div>
  );
}

export function Spinner({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-16 text-sm text-ink-500">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" />
      {label}
    </div>
  );
}

export function ErrorNote({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
      {children}
    </div>
  );
}

export function SuccessNote({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
      {children}
    </div>
  );
}
