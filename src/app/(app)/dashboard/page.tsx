import Link from 'next/link';
import { db } from '@/lib/db';
import { getAuth, resolveOrgId, roleFor } from '@/lib/auth';
import { ensureSeeded } from '@/lib/bootstrap';
import { monthlySeries } from '@/lib/reports';
import { generateInsights } from '@/lib/insights';
import { money, compactMoney, fmtDate, round2, todayISO, daysAgo, pct } from '@/lib/format';
import { effectiveStatus } from '@/lib/gst';
import { PageHeader, Card, StatCard, StatusBadge, Badge } from '@/components/ui';
import { BarChart, Donut, ProgressBar } from '@/components/charts';
import {
  ReceiptText, Wallet, TrendingUp, AlertTriangle, Landmark, Package,
  ArrowRight, Sparkles, ClipboardList, ChevronRight,
} from 'lucide-react';

export const dynamic = 'force-dynamic';

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  await ensureSeeded();
  const auth = await getAuth();
  if (!auth) return null;
  const url = new URL('/dashboard', 'http://internal');
  const orgId = await resolveOrgId(auth, url);
  if (!orgId) return null;
  const role = roleFor(auth, orgId);
  const sp = await searchParams;
  void sp;

  const org = db.prepare('SELECT * FROM organizations WHERE id = ?').get(orgId) as Record<string, any>;
  const today = todayISO();

  const k = db
    .prepare(
      `SELECT
        (SELECT COALESCE(SUM(total),0) FROM invoices WHERE org_id = ? AND issue_date >= ? AND status != 'CANCELLED') AS revenue_30,
        (SELECT COALESCE(SUM(total - amount_paid),0) FROM invoices WHERE org_id = ? AND status IN ('SENT','PARTIAL')) AS receivables,
        (SELECT COALESCE(SUM(total - amount_paid),0) FROM purchases WHERE org_id = ? AND status = 'RECEIVED') AS payables,
        (SELECT COUNT(*) FROM invoices WHERE org_id = ? AND status IN ('SENT','PARTIAL') AND due_date < ?) AS overdue_count,
        (SELECT COALESCE(SUM(total - amount_paid),0) FROM invoices WHERE org_id = ? AND status IN ('SENT','PARTIAL') AND due_date < ?) AS overdue_amount,
        (SELECT COUNT(*) FROM invoices WHERE org_id = ? AND status = 'DRAFT') AS drafts`,
    )
    .get(orgId, daysAgo(30), orgId, orgId, orgId, today, orgId, today, orgId) as Record<string, number>;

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

  const stock = db
    .prepare(
      `SELECT COALESCE(SUM(il.qty * p.purchase_price), 0) AS value FROM inventory_levels il
       JOIN products p ON p.id = il.product_id WHERE il.org_id = ?`,
    )
    .get(orgId) as { value: number };

  const lowStock = db
    .prepare(
      `SELECT p.sku, p.name, p.reorder_level, COALESCE(SUM(il.qty),0) AS stock
       FROM products p LEFT JOIN inventory_levels il ON il.product_id = p.id
       WHERE p.org_id = ? AND p.reorder_level > 0
       GROUP BY p.id HAVING stock <= p.reorder_level ORDER BY stock LIMIT 5`,
    )
    .all(orgId) as Array<{ sku: string; name: string; reorder_level: number; stock: number }>;

  const series = monthlySeries(orgId, 6);
  const recent = db
    .prepare(
      `SELECT id, number, customer_name, issue_date, due_date, status, total, amount_paid
       FROM invoices WHERE org_id = ? ORDER BY issue_date DESC, rowid DESC LIMIT 7`,
    )
    .all(orgId) as Array<Record<string, any>>;

  const openInv = db
    .prepare(
      `SELECT due_date, total - amount_paid AS due FROM invoices
       WHERE org_id = ? AND status IN ('SENT','PARTIAL') AND due_date IS NOT NULL`,
    )
    .all(orgId) as Array<{ due_date: string; due: number }>;
  const aging = { current: 0, d30: 0, d60: 0, d90: 0 };
  for (const i of openInv) {
    const late = Math.round(
      (new Date(`${today}T00:00:00`).getTime() - new Date(`${i.due_date}T00:00:00`).getTime()) / 86400000,
    );
    if (late <= 0) aging.current += i.due;
    else if (late <= 30) aging.d30 += i.due;
    else if (late <= 60) aging.d60 += i.due;
    else aging.d90 += i.due;
  }

  const topCustomers = db
    .prepare(
      `SELECT customer_name, SUM(total) AS total FROM invoices
       WHERE org_id = ? AND issue_date >= ? AND status != 'CANCELLED'
       GROUP BY customer_name ORDER BY total DESC LIMIT 5`,
    )
    .all(orgId, daysAgo(90)) as Array<{ customer_name: string; total: number }>;

  const tasks = db
    .prepare(
      `SELECT id, title, priority, status, due_date FROM tasks
       WHERE org_id = ? AND status != 'DONE'
       ORDER BY CASE WHEN due_date IS NULL THEN 1 ELSE 0 END, due_date LIMIT 4`,
    )
    .all(orgId) as Array<Record<string, any>>;

  const setup = db
    .prepare(
      `SELECT
        (SELECT COUNT(*) FROM products WHERE org_id = ?) products,
        (SELECT COUNT(*) FROM invoices WHERE org_id = ?) invoices,
        (SELECT COUNT(*) FROM purchases WHERE org_id = ?) purchases,
        (SELECT COUNT(*) FROM memberships WHERE org_id = ?) members,
        (SELECT COALESCE(gstin,'') FROM organizations WHERE id = ?) gstin`,
    )
    .get(orgId, orgId, orgId, orgId, orgId) as Record<string, any>;

  const setupSteps = [
    { done: setup.products > 0, label: 'Add your first product', href: '/products/new' },
    { done: setup.invoices > 0, label: 'Make your first sale at POS', href: '/pos' },
    { done: setup.purchases > 0, label: 'Record a supplier purchase', href: '/purchases/new' },
    { done: !!setup.gstin, label: 'Set your GSTIN', href: '/settings' },
    { done: setup.members > 1, label: 'Invite your staff', href: '/team' },
  ];
  const setupPending = setupSteps.filter((x) => !x.done);

  const insights = generateInsights(orgId).slice(0, 4);
  const gstNet = round2(gst.output - gst.input);
  const ar = k.receivables;
  const totalAging = aging.current + aging.d30 + aging.d60 + aging.d90 || 1;

  return (
    <div>
      <PageHeader
        title={`Good ${new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 17 ? 'afternoon' : 'evening'}, ${auth.user.name.split(' ')[0]} 👋`}
        subtitle={`${org.name} · ${org.state_name} · FY books with double-entry accounting`}
        actions={
          <>
            <Link href="/invoices/new" className="btn-primary btn-sm">
              <ReceiptText size={15} /> New invoice
            </Link>
            <Link href="/purchases/ocr" className="btn-secondary btn-sm">
              OCR purchase
            </Link>
          </>
        }
      />

      {setupPending.length ? (
        <Card className="mb-5 p-4">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <p className="text-xs font-bold uppercase tracking-widest text-ink-400">
              Finish setup · {setupSteps.length - setupPending.length}/{setupSteps.length}
            </p>
            <div className="flex flex-wrap gap-2">
              {setupSteps.map((step) => (
                <Link
                  key={step.label}
                  href={step.href}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                    step.done
                      ? 'border-[#cce9dc] bg-[#e9f6f0] text-[#16835d]'
                      : 'border-ink-200 bg-white text-ink-600 hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700'
                  }`}
                >
                  {step.done ? '✓ ' : '→ '}
                  {step.label}
                </Link>
              ))}
            </div>
          </div>
        </Card>
      ) : null}

      {/* KPI row */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 xl:grid-cols-6">
        <StatCard
          label="Revenue (30d)"
          value={compactMoney(k.revenue_30)}
          sub={`${recent.length} recent invoices`}
          icon={<TrendingUp size={17} />}
        />
        <StatCard
          label="Receivables"
          value={compactMoney(ar)}
          sub={`${k.overdue_count} overdue · ${compactMoney(k.overdue_amount)}`}
          tone={k.overdue_count > 0 ? 'amber' : 'green'}
          icon={<Wallet size={17} />}
        />
        <StatCard
          label="Payables"
          value={compactMoney(k.payables)}
          sub="Supplier dues"
          icon={<Landmark size={17} />}
        />
        <StatCard
          label="Cash & bank"
          value={compactMoney(cash.cash)}
          sub="Ledger balance"
          tone={cash.cash < 0 ? 'red' : 'green'}
          icon={<Wallet size={17} />}
        />
        <StatCard
          label="GST this month"
          value={compactMoney(gstNet)}
          sub={`Out ${compactMoney(gst.output)} · purchase tax ${compactMoney(gst.input)}`}
          tone={gstNet > 0 ? 'amber' : 'green'}
          icon={<Landmark size={17} />}
        />
        <StatCard
          label="Stock value"
          value={compactMoney(stock.value)}
          sub={lowStock.length ? `${lowStock.length} low-stock SKUs` : 'All stocked'}
          tone={lowStock.length ? 'amber' : 'default'}
          icon={<Package size={17} />}
        />
      </div>

      {/* Charts row */}
      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-ink-800">Revenue vs purchases</h2>
              <p className="text-xs text-ink-400">Last 6 months · invoiced totals</p>
            </div>
            <div className="flex items-center gap-3 text-[11px] font-medium text-ink-500">
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-brand-600" /> Revenue</span>
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#7c5cfc]" /> Purchases</span>
            </div>
          </div>
          <BarChart
            data={series.map((s) => ({ label: s.label, value: s.revenue, value2: s.expense }))}
            color="#f36f21"
            color2="#7c5cfc"
            height={190}
          />
        </Card>

        <Card className="p-5">
          <h2 className="text-sm font-bold text-ink-800">Receivables ageing</h2>
          <p className="text-xs text-ink-400">Outstanding by bucket</p>
          <div className="mt-4">
            <Donut
              size={118}
              centerValue={compactMoney(ar)}
              centerLabel="outstanding"
              segments={[
                { label: 'Current', value: round2(aging.current), color: '#16835d' },
                { label: '1–30d late', value: round2(aging.d30), color: '#f5a524' },
                { label: '31–60d late', value: round2(aging.d60), color: '#f97f3d' },
                { label: '60d+ late', value: round2(aging.d90), color: '#e5484d' },
              ].filter((s) => s.value > 0)}
            />
          </div>
          <div className="mt-4 space-y-2">
            {[
              ['Current', aging.current, 'bg-emerald-500'],
              ['1–30 days', aging.d30, 'bg-amber-500'],
              ['31–60 days', aging.d60, 'bg-orange-500'],
              ['60+ days', aging.d90, 'bg-rose-500'],
            ].map(([label, val, cls]) => (
              <div key={label as string} className="flex items-center gap-2 text-xs">
                <span className={`h-2 w-2 rounded-full ${cls as string}`} />
                <span className="text-ink-500">{label as string}</span>
                <span className="ml-auto font-semibold tabular-nums text-ink-800">{money(val as number)}</span>
                <span className="w-10 text-right text-ink-400">
                  {pct(((val as number) / totalAging) * 100)}
                </span>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* Insights + recent + tasks */}
      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-sm font-bold text-ink-800">
              <Sparkles size={15} className="text-brand-600" /> AI insights
            </h2>
            <Link href="/insights" className="text-xs font-semibold text-brand-600 hover:underline">
              View all
            </Link>
          </div>
          <div className="space-y-2.5">
            {insights.map((ins) => (
              <div
                key={ins.id}
                className={`rounded-lg border p-3 ${
                  ins.severity === 'critical'
                    ? 'border-rose-200 bg-rose-50'
                    : ins.severity === 'warning'
                      ? 'border-amber-200 bg-amber-50'
                      : ins.severity === 'success'
                        ? 'border-emerald-200 bg-emerald-50'
                        : 'border-ink-200 bg-ink-50'
                }`}
              >
                <p className="text-[13px] font-semibold text-ink-800">{ins.title}</p>
                <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-ink-500">{ins.body}</p>
              </div>
            ))}
          </div>
        </Card>

        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-ink-100 px-5 py-4">
            <h2 className="text-sm font-bold text-ink-800">Recent invoices</h2>
            <Link href="/invoices" className="text-xs font-semibold text-brand-600 hover:underline">
              All invoices
            </Link>
          </div>
          <ul className="divide-y divide-ink-100">
            {recent.map((inv) => (
              <li key={inv.id}>
                <Link
                  href={`/invoices/${inv.id}`}
                  className="flex items-center gap-3 px-5 py-2.5 hover:bg-ink-50"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink-800">{inv.number}</p>
                    <p className="truncate text-xs text-ink-500">{inv.customer_name}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-bold tabular-nums text-ink-900">{money(inv.total)}</p>
                    <p className="text-[11px] text-ink-400">{fmtDate(inv.issue_date)}</p>
                  </div>
                  <StatusBadge status={effectiveStatus(inv as never)} />
                  <ChevronRight size={14} className="text-ink-300 shrink-0" />
                </Link>
              </li>
            ))}
            {!recent.length ? (
              <li className="px-5 py-8 text-center text-sm text-ink-400">No invoices yet.</li>
            ) : null}
          </ul>
        </Card>

        <div className="space-y-5">
          <Card className="p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-sm font-bold text-ink-800">
                <ClipboardList size={15} className="text-violet-600" /> Open tasks
              </h2>
              <Link href="/console/tasks" className="text-xs font-semibold text-brand-600 hover:underline">
                Task board
              </Link>
            </div>
            {tasks.length ? (
              <ul className="space-y-2">
                {tasks.map((t) => (
                  <li key={t.id} className="flex items-start gap-2 rounded-lg border border-ink-200 px-3 py-2">
                    <span
                      className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                        t.priority === 'URGENT' || t.priority === 'HIGH' ? 'bg-rose-500' : 'bg-amber-400'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium text-ink-800">{t.title}</p>
                      <p className="text-[11px] text-ink-400">
                        {t.due_date ? `Due ${fmtDate(t.due_date)}` : 'No due date'} ·{' '}
                        {String(t.status).replace('_', ' ')}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-4 text-center text-sm text-ink-400">No open tasks 🎉</p>
            )}
          </Card>

          <Card className="p-5">
            <h2 className="mb-3 text-sm font-bold text-ink-800">Top customers · 90 days</h2>
            <div className="space-y-3">
              {topCustomers.map((c, i) => {
                const max = topCustomers[0]?.total || 1;
                return (
                  <div key={c.customer_name}>
                    <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
                      <span className="truncate font-medium text-ink-700">{c.customer_name}</span>
                      <span className="shrink-0 font-semibold tabular-nums text-ink-900">{compactMoney(c.total)}</span>
                    </div>
                    <ProgressBar value={(c.total / max) * 100} tone={i === 0 ? 'brand' : 'green'} />
                  </div>
                );
              })}
              {!topCustomers.length ? (
                <p className="py-3 text-center text-sm text-ink-400">No sales yet.</p>
              ) : null}
            </div>
          </Card>
        </div>
      </div>

      {/* Quick actions */}
      <div className="mt-6 flex flex-wrap gap-2 no-print">
        {[
          ['/invoices/new', 'New invoice'],
          ['/purchases/new', 'Record purchase'],
          ['/purchases/ocr', 'AI OCR capture'],
          ['/products/new', 'Add product'],
          ['/gst?tab=itc', 'ITC reconciliation'],
          ['/accounting?tab=trial', 'Trial balance'],
        ].map(([href, label]) => (
          <Link key={href} href={href} className="btn-secondary btn-sm">
            {label} <ArrowRight size={13} />
          </Link>
        ))}
        {role === 'ACCOUNTANT' ? (
          <Badge tone="violet">Professional workspace active</Badge>
        ) : null}
      </div>

      {lowStock.length ? (
        <Card className="mt-5 border-amber-200 bg-amber-50/60 p-4 no-print">
          <p className="flex items-center gap-1.5 text-sm font-bold text-amber-800">
            <AlertTriangle size={15} /> Stock alerts
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {lowStock.map((p) => (
              <span key={p.sku} className="rounded-lg border border-amber-200 bg-white px-2.5 py-1 text-xs text-amber-900">
                <strong>{p.name}</strong> — {Math.round(p.stock)} left (reorder at {p.reorder_level})
              </span>
            ))}
          </div>
        </Card>
      ) : null}
    </div>
  );
}
