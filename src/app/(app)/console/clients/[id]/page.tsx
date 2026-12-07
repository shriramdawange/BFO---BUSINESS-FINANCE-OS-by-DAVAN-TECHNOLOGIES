import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { db } from '@/lib/db';
import { getAuth } from '@/lib/auth';
import { ensureSeeded } from '@/lib/bootstrap';
import { money, fmtDate, todayISO, compactMoney } from '@/lib/format';
import { profitAndLoss, trialBalance } from '@/lib/reports';
import { gstr1, gstr3b, itcReconciliation, listFilings } from '@/lib/gst-reports';
import { generateInsights } from '@/lib/insights';
import { effectiveStatus } from '@/lib/gst';
import { PageHeader, Card, StatusBadge, Badge, Tabs } from '@/components/ui';
import { TaskBoard } from '@/components/task-board';
import { ArrowLeft, BookOpenCheck, Landmark, Sparkles, ReceiptText, ExternalLink } from 'lucide-react';
import { plain } from '@/lib/plain';

export const dynamic = 'force-dynamic';

export default async function ClientWorkspacePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  await ensureSeeded();
  const auth = await getAuth();
  if (!auth) redirect('/login');
  const { id } = await params;
  const sp = await searchParams;

  // Must be a member of this client org
  const membership = db
    .prepare('SELECT role FROM memberships WHERE user_id = ? AND org_id = ? AND status = ?')
    .get(auth.user.id, id, 'ACTIVE') as { role: string } | undefined;
  if (!membership) notFound();

  const org = db.prepare('SELECT * FROM organizations WHERE id = ?').get(id) as Record<string, any>;
  const today = todayISO();
  const tab = ['overview', 'gst', 'tasks'].includes(sp.tab || '') ? sp.tab! : 'overview';

  const tasks = db
    .prepare(
      `SELECT * FROM tasks WHERE org_id = ?
       ORDER BY CASE priority WHEN 'URGENT' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'MEDIUM' THEN 2 ELSE 3 END,
                CASE WHEN due_date IS NULL THEN 1 ELSE 0 END, due_date`,
    )
    .all(id) as Array<Record<string, any>>;

  const pl = profitAndLoss(id);
  const tb = trialBalance(id);
  const recentInv = db
    .prepare(
      `SELECT id, number, customer_name, issue_date, status, total, amount_paid
       FROM invoices WHERE org_id = ? ORDER BY issue_date DESC LIMIT 8`,
    )
    .all(id) as Array<Record<string, any>>;
  const overdue = db
    .prepare(
      `SELECT COUNT(*) c, COALESCE(SUM(total - amount_paid),0) s FROM invoices
       WHERE org_id = ? AND status IN ('SENT','PARTIAL') AND due_date < ?`,
    )
    .get(id, today) as { c: number; s: number };
  const insights = generateInsights(id).slice(0, 3);
  const period = today.slice(0, 7);
  const filings = listFilings(id, 6);
  const currentFiling = filings.find((f) => f.period === period);
  const itc = itcReconciliation(id, period);

  return (
    <div>
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            <Link href="/console" className="btn-ghost btn-sm -ml-2" aria-label="Back">
              <ArrowLeft size={15} />
            </Link>
            {org.name}
            <Badge tone={membership.role === 'ACCOUNTANT' ? 'violet' : 'indigo'}>{membership.role}</Badge>
          </span>
        }
        subtitle={`GSTIN ${org.gstin || '—'} · ${org.state_name} · client workspace (read/write books access)`}
        actions={
          <>
            <Link href={`/dashboard?org=${id}`} className="btn-secondary btn-sm">
              <ExternalLink size={14} /> Open as workspace
            </Link>
          </>
        }
      />

      <Tabs
        tabs={[
          { id: 'overview', label: 'Overview' },
          { id: 'gst', label: 'GST & ITC' },
          { id: 'tasks', label: `Tasks (${tasks.filter((t) => t.status !== 'DONE').length})` },
        ]}
        active={tab}
        basePath={`/console/clients/${id}`}
      />

      {tab === 'overview' ? (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi label="Lifetime income" value={money(pl.totalIncome)} />
            <Kpi label="Net result" value={money(Math.abs(pl.netProfit))} sub={pl.netProfit >= 0 ? 'profit' : 'loss'} tone={pl.netProfit >= 0 ? 'green' : 'red'} />
            <Kpi label="Overdue AR" value={money(overdue.s)} sub={`${overdue.c} invoices`} tone={overdue.c ? 'red' : 'green'} />
            <Kpi label="Books" value={tb.balanced ? 'Balanced ✓' : 'Imbalanced ✗'} tone={tb.balanced ? 'green' : 'red'} />
          </div>

          <div className="grid gap-5 lg:grid-cols-3">
            <Card className="overflow-hidden lg:col-span-2">
              <div className="border-b border-ink-100 px-5 py-3.5 flex items-center justify-between">
                <h2 className="flex items-center gap-1.5 text-sm font-bold text-ink-800">
                  <ReceiptText size={14} className="text-brand-600" /> Recent invoices
                </h2>
                <span className="text-xs text-ink-400">Client&apos;s sales ledger</span>
              </div>
              <ul className="divide-y divide-ink-100">
                {recentInv.map((inv) => (
                  <li key={inv.id} className="flex items-center gap-3 px-5 py-2.5 text-sm">
                    <span className="font-mono text-xs font-semibold text-ink-700">{inv.number}</span>
                    <span className="min-w-0 flex-1 truncate text-ink-600">{inv.customer_name}</span>
                    <span className="text-xs text-ink-400">{fmtDate(inv.issue_date)}</span>
                    <span className="font-bold tabular-nums">{money(inv.total)}</span>
                    <StatusBadge status={effectiveStatus(inv as never)} />
                  </li>
                ))}
                {!recentInv.length ? <li className="px-5 py-8 text-center text-sm text-ink-400">No invoices.</li> : null}
              </ul>
            </Card>

            <div className="space-y-5">
              <Card className="p-5">
                <h2 className="flex items-center gap-1.5 text-sm font-bold text-ink-800">
                  <Sparkles size={14} className="text-brand-600" /> AI signals
                </h2>
                <div className="mt-3 space-y-2">
                  {insights.map((i) => (
                    <div key={i.id} className={`rounded-lg border p-2.5 ${
                      i.severity === 'critical' ? 'border-rose-200 bg-rose-50'
                      : i.severity === 'warning' ? 'border-amber-200 bg-amber-50'
                      : 'border-ink-200 bg-ink-50'
                    }`}>
                      <p className="text-xs font-semibold text-ink-800">{i.title}</p>
                      <p className="mt-0.5 line-clamp-2 text-[11px] text-ink-500">{i.body}</p>
                    </div>
                  ))}
                </div>
              </Card>
              <Card className="p-5">
                <h2 className="text-sm font-bold text-ink-800">Filing status</h2>
                <div className="mt-3 flex items-center justify-between">
                  <span className="text-sm text-ink-600">{period}</span>
                  <StatusBadge status={currentFiling?.status || 'DRAFT'} />
                </div>
                <Link href={`/console/clients/${id}?tab=gst`} className="mt-3 block text-xs font-bold text-brand-600 hover:underline">
                  Open GST workspace →
                </Link>
              </Card>
            </div>
          </div>
        </div>
      ) : null}

      {tab === 'gst' ? (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi label="GSTR-1 invoices" value={String(gstr1(id, period).rows.length)} sub={period} />
            <Kpi label="Output tax" value={compactMoney(gstr3b(id, period).outward.cgst + gstr3b(id, period).outward.sgst + gstr3b(id, period).outward.igst)} sub="this period" />
            <Kpi label="Purchase tax recorded" value={compactMoney(gstr3b(id, period).inward.purchaseTaxRecorded)} tone="green" />
            <Kpi label="ITC match score" value={`${itc.score}%`} tone={itc.score >= 90 ? 'green' : itc.score >= 70 ? 'amber' : 'red'} />
          </div>

          <Card className="overflow-x-auto">
            <div className="border-b border-ink-100 px-5 py-3.5 flex items-center gap-2">
              <Landmark size={15} className="text-brand-600" />
              <h2 className="text-sm font-bold text-ink-800">ITC reconciliation · {period}</h2>
              <Badge tone={itc.score >= 90 ? 'green' : itc.score >= 70 ? 'amber' : 'red'}>{itc.score}% matched</Badge>
            </div>
            <table className="w-full min-w-[640px]">
              <thead>
                <tr className="border-b border-ink-200 bg-ink-50">
                  <th className="th">Status</th>
                  <th className="th">Invoice</th>
                  <th className="th">Supplier</th>
                  <th className="th text-right">Books</th>
                  <th className="th text-right">2B</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {itc.rows.slice(0, 12).map((r, i) => (
                  <tr key={i}>
                    <td className="td"><StatusBadge status={r.status} /></td>
                    <td className="td font-mono text-xs">{r.invoice_no}</td>
                    <td className="td text-sm">{r.supplier_name}</td>
                    <td className="td text-right tabular-nums">{money(r.books_tax)}</td>
                    <td className="td text-right tabular-nums">{money(r.gstr2b_tax)}</td>
                  </tr>
                ))}
                {!itc.rows.length ? (
                  <tr><td className="td py-8 text-center text-ink-400" colSpan={5}>No purchases in this period.</td></tr>
                ) : null}
              </tbody>
            </table>
          </Card>
        </div>
      ) : null}

      {tab === 'tasks' ? <TaskBoard tasks={plain(tasks) as never} canManage /> : null}

      <p className="mt-6 flex items-center gap-1.5 text-xs text-ink-400">
        <BookOpenCheck size={13} />
        Every action you take in this workspace is written to the client&apos;s audit trail under your name.
      </p>
    </div>
  );
}

function Kpi({ label, value, sub, tone = 'default' }: { label: string; value: string; sub?: string; tone?: string }) {
  const cls = tone === 'green' ? 'text-emerald-600' : tone === 'red' ? 'text-rose-600' : tone === 'amber' ? 'text-amber-600' : 'text-ink-900';
  return (
    <Card className="p-4">
      <p className="text-[10px] font-bold uppercase tracking-wide text-ink-400">{label}</p>
      <p className={`mt-1 text-lg font-black tabular-nums ${cls}`}>{value}</p>
      {sub ? <p className="text-[11px] text-ink-400">{sub}</p> : null}
    </Card>
  );
}
