import Link from 'next/link';
import { db } from '@/lib/db';
import { getAuth } from '@/lib/auth';
import { ensureSeeded } from '@/lib/bootstrap';
import { money, fmtDate, todayISO } from '@/lib/format';
import { PageHeader, Card, StatusBadge, Badge, EmptyState } from '@/components/ui';
import { TaskBoard } from '@/components/task-board';
import {
  Briefcase, Building2, AlertTriangle, CheckCircle2, ArrowRight,
  FileCheck2, Users, CalendarClock, Sparkles,
} from 'lucide-react';
import { plain } from '@/lib/plain';

export const dynamic = 'force-dynamic';

export default async function ConsolePage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  await ensureSeeded();
  const auth = await getAuth();
  if (!auth) return null;
  const sp = await searchParams;
  const view = sp.view === 'tasks' ? 'tasks' : 'clients';

  const clients = db
    .prepare(
      `SELECT o.id, o.name, o.gstin, o.state_name, m.role
       FROM memberships m JOIN organizations o ON o.id = m.org_id
       WHERE m.user_id = ? AND m.status = 'ACTIVE'
       ORDER BY CASE m.role WHEN 'ACCOUNTANT' THEN 0 ELSE 1 END, o.name`,
    )
    .all(auth.user.id) as Array<{ id: string; name: string; gstin: string | null; state_name: string; role: string }>;

  const today = todayISO();

  const clientStats = clients.map((c) => {
    const openTasks = db
      .prepare("SELECT COUNT(*) c FROM tasks WHERE org_id = ? AND status != 'DONE'")
      .get(c.id) as { c: number };
    const overdueInv = db
      .prepare(
        `SELECT COUNT(*) c, COALESCE(SUM(total - amount_paid),0) s FROM invoices
         WHERE org_id = ? AND status IN ('SENT','PARTIAL') AND due_date < ?`,
      )
      .get(c.id, today) as { c: number; s: number };
    const unfiled = db
      .prepare(
        `SELECT COUNT(DISTINCT substr(issue_date,1,7)) c FROM invoices
         WHERE org_id = ? AND status != 'CANCELLED'
           AND substr(issue_date,1,7) NOT IN (SELECT period FROM gst_filings WHERE org_id = ? AND status = 'FILED')`,
      )
      .get(c.id, c.id) as { c: number };
    const revenue90 = db
      .prepare(
        `SELECT COALESCE(SUM(total),0) s FROM invoices
         WHERE org_id = ? AND issue_date >= ? AND status != 'CANCELLED'`,
      )
      .get(c.id, today.slice(0, 8) + String(Math.max(1, Number(today.slice(8, 10)) - 90)).padStart(2, '0')) as { s: number };
    const health =
      overdueInv.c > 2 || unfiled.c > 3 ? 'AT_RISK' : overdueInv.c > 0 || unfiled.c > 1 ? 'ATTENTION' : 'HEALTHY';
    return { ...c, open_tasks: openTasks.c, overdue: overdueInv.c, overdue_amount: overdueInv.s, unfiled: unfiled.c, revenue90: revenue90.s, health };
  });

  const allTasks = db
    .prepare(
      `SELECT t.*, o.name AS org_name FROM tasks t JOIN organizations o ON o.id = t.org_id
       WHERE t.org_id IN (SELECT org_id FROM memberships WHERE user_id = ? AND status = 'ACTIVE')
       ORDER BY CASE t.priority WHEN 'URGENT' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'MEDIUM' THEN 2 ELSE 3 END,
                CASE WHEN t.due_date IS NULL THEN 1 ELSE 0 END, t.due_date`,
    )
    .all(auth.user.id) as Array<Record<string, any>>;

  const openCount = allTasks.filter((t) => t.status !== 'DONE').length;
  const dueSoon = allTasks.filter(
    (t) => t.status !== 'DONE' && t.due_date && t.due_date <= today && t.due_date >= today,
  ).length;
  const atRiskClients = clientStats.filter((c) => c.health !== 'HEALTHY').length;

  return (
    <div>
      <PageHeader
        title="Professional services console"
        subtitle={`Secure workspace for authorised practitioners · ${clients.length} client${clients.length === 1 ? '' : 's'} · signed in as ${auth.user.title || 'professional'}`}
        actions={
          <div className="flex gap-1.5 rounded-lg border border-ink-200 bg-white p-1">
            <Link
              href="/console"
              className={`rounded-md px-3 py-1.5 text-xs font-semibold ${view === 'clients' ? 'bg-brand-600 text-white' : 'text-ink-600'}`}
            >
              Client portfolio
            </Link>
            <Link
              href="/console?view=tasks"
              className={`rounded-md px-3 py-1.5 text-xs font-semibold ${view === 'tasks' ? 'bg-brand-600 text-white' : 'text-ink-600'}`}
            >
              Task board
            </Link>
          </div>
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Clients" value={String(clients.length)} icon={<Building2 size={16} />} />
        <Stat label="Open tasks" value={String(openCount)} icon={<CalendarClock size={16} />} tone={dueSoon ? 'amber' : 'default'} />
        <Stat label="Clients at risk" value={String(atRiskClients)} icon={<AlertTriangle size={16} />} tone={atRiskClients ? 'red' : 'green'} />
        <Stat label="GST periods open" value={String(clientStats.reduce((s, c) => s + c.unfiled, 0))} icon={<FileCheck2 size={16} />} />
      </div>

      {view === 'clients' ? (
        clientStats.length ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {clientStats.map((c) => (
              <Link key={c.id} href={`/console/clients/${c.id}`} className="card p-5 hover:shadow-pop transition-shadow group">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-bold text-ink-900 group-hover:text-brand-700">{c.name}</p>
                    <p className="font-mono text-[11px] text-ink-400">{c.gstin || 'No GSTIN'} · {c.state_name}</p>
                  </div>
                  <StatusBadge status={c.health} />
                </div>

                <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg bg-ink-50 py-2">
                    <p className="text-sm font-black tabular-nums">{money(c.revenue90, false)}</p>
                    <p className="text-[9px] uppercase tracking-wide text-ink-400">90d revenue</p>
                  </div>
                  <div className="rounded-lg bg-ink-50 py-2">
                    <p className={`text-sm font-black tabular-nums ${c.overdue ? 'text-rose-600' : 'text-emerald-600'}`}>{c.overdue}</p>
                    <p className="text-[9px] uppercase tracking-wide text-ink-400">Overdue AR</p>
                  </div>
                  <div className="rounded-lg bg-ink-50 py-2">
                    <p className={`text-sm font-black tabular-nums ${c.open_tasks ? 'text-amber-600' : 'text-ink-400'}`}>{c.open_tasks}</p>
                    <p className="text-[9px] uppercase tracking-wide text-ink-400">Tasks</p>
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1 text-ink-500">
                    <Badge tone={c.role === 'ACCOUNTANT' ? 'violet' : 'indigo'}>{c.role}</Badge>
                  </span>
                  <span className="font-semibold text-brand-600 group-hover:underline flex items-center gap-1">
                    Open books <ArrowRight size={12} />
                  </span>
                </div>
                {c.unfiled > 0 ? (
                  <p className="mt-2 flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] font-medium text-amber-800">
                    <AlertTriangle size={12} /> {c.unfiled} GST period{c.unfiled === 1 ? '' : 's'} pending filing
                  </p>
                ) : (
                  <p className="mt-2 flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-[11px] font-medium text-emerald-800">
                    <CheckCircle2 size={12} /> GST filings up to date
                  </p>
                )}
              </Link>
            ))}
          </div>
        ) : (
          <EmptyState
            icon={<Users size={40} />}
            title="No client workspaces yet"
            body="Business owners invite you as an Accountant from Team & Audit. You'll see their books here instantly."
          />
        )
      ) : (
        <TaskBoard tasks={plain(allTasks) as never} canManage />
      )}

      {view === 'clients' && clientStats.length ? (
        <Card className="mt-6 border-violet-200 bg-violet-50/60 p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <Sparkles size={18} className="mt-0.5 shrink-0 text-violet-600" />
              <div>
                <p className="text-sm font-bold text-ink-900">Portfolio intelligence</p>
                <p className="text-xs text-ink-600">
                  {atRiskClients} client{atRiskClients === 1 ? '' : 's'} need attention ·{' '}
                  {clientStats.reduce((s, c) => s + c.overdue, 0)} overdue invoice(s) across the book ·{' '}
                  {allTasks.filter((t) => t.status === 'DONE').length} tasks completed
                </p>
              </div>
            </div>
            <Link href="/console?view=tasks" className="btn-primary btn-sm">
              <Briefcase size={14} /> Manage tasks
            </Link>
          </div>
        </Card>
      ) : null}
    </div>
  );
}

function Stat({
  label,
  value,
  icon,
  tone = 'default',
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  tone?: 'default' | 'amber' | 'red' | 'green';
}) {
  const cls = tone === 'red' ? 'text-rose-600' : tone === 'amber' ? 'text-amber-600' : tone === 'green' ? 'text-emerald-600' : 'text-ink-900';
  return (
    <Card className="p-4 flex items-center gap-3">
      <div className="rounded-lg bg-violet-50 p-2.5 text-violet-600">{icon}</div>
      <div>
        <p className={`text-xl font-black tabular-nums ${cls}`}>{value}</p>
        <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-500">{label}</p>
      </div>
    </Card>
  );
}
