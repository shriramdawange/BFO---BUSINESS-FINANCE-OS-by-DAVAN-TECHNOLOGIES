import { db } from '@/lib/db';
import { getAuth, resolveOrgId, roleFor } from '@/lib/auth';
import { ensureSeeded } from '@/lib/bootstrap';
import { gstr1, gstr3b, itcReconciliation, listFilings } from '@/lib/gst-reports';
import { money, num, fmtDate, periodLabel, currentPeriod, shiftPeriod } from '@/lib/format';
import { PageHeader, Card, Tabs, Badge, StatusBadge, EmptyState } from '@/components/ui';
import { FilingActions } from '@/components/filing-actions';
import { ItcReport } from '@/components/itc-report';
import { Landmark, FileSpreadsheet, ArrowLeft, ArrowRight, CheckCircle2, AlertTriangle, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { plain } from '@/lib/plain';

export const dynamic = 'force-dynamic';

const TABS = [
  { id: 'overview', label: 'Filings' },
  { id: 'gstr1', label: 'GSTR-1' },
  { id: 'gstr3b', label: 'GSTR-3B' },
  { id: 'itc', label: 'ITC reconciliation' },
];

export default async function GstPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; period?: string }>;
}) {
  await ensureSeeded();
  const auth = await getAuth();
  if (!auth) return null;
  const orgId = await resolveOrgId(auth, new URL('/gst', 'http://internal'));
  if (!orgId) return null;
  const role = roleFor(auth, orgId);
  const sp = await searchParams;
  const tab = TABS.some((t) => t.id === (sp.tab || 'overview')) ? sp.tab || 'overview' : 'overview';
  const period = /^\d{4}-\d{2}$/.test(sp.period || '') ? sp.period! : currentPeriod();

  const org = db
    .prepare('SELECT name, gstin, state_name FROM organizations WHERE id = ?')
    .get(orgId) as { name: string; gstin: string | null; state_name: string };
  const filings = listFilings(orgId, 24);
  const canFile = role && ['OWNER', 'MANAGER', 'ACCOUNTANT'].includes(role);

  const periodLink = (p: string, t: string) => `/gst?tab=${t}&period=${p}`;

  return (
    <div>
      <PageHeader
        title="GST & compliance"
        subtitle={`${org.name} · GSTIN ${org.gstin || 'not configured'} · home state ${org.state_name}`}
        actions={
          <div className="flex items-center gap-1 rounded-lg border border-ink-200 bg-white p-1 no-print">
            <Link href={periodLink(shiftPeriod(period, -1), tab)} className="btn-ghost btn-sm px-2" aria-label="Previous period">
              <ArrowLeft size={14} />
            </Link>
            <span className="px-2 text-sm font-semibold tabular-nums text-ink-700">{periodLabel(period)}</span>
            <Link href={periodLink(shiftPeriod(period, 1), tab)} className="btn-ghost btn-sm px-2" aria-label="Next period">
              <ArrowRight size={14} />
            </Link>
          </div>
        }
      />
      <Tabs tabs={TABS} active={tab} basePath="/gst" />

      {tab === 'overview' ? (
        <GstOverview orgId={orgId} period={period} filings={filings} canFile={!!canFile} />
      ) : null}

      {tab === 'gstr1' ? <Gstr1View orgId={orgId} period={period} canFile={!!canFile} /> : null}
      {tab === 'gstr3b' ? <Gstr3bView orgId={orgId} period={period} canFile={!!canFile} /> : null}
      {tab === 'itc' ? <ItcReportView orgId={orgId} period={period} /> : null}
    </div>
  );
}

function GstOverview({
  orgId,
  period,
  filings,
  canFile,
}: {
  orgId: string;
  period: string;
  filings: Array<{ period: string; kind: string; status: string; filed_at: string | null }>;
  canFile: boolean;
}) {
  const g3 = gstr3b(orgId, period);
  const recent = filings.slice(0, 10);

  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <Card className="p-5 lg:col-span-2">
        <h2 className="flex items-center gap-2 text-sm font-bold text-ink-800">
          <Landmark size={15} className="text-brand-600" /> {periodLabel(period)} return summary
        </h2>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <MiniStat label="Outward taxable" value={money(g3.outward.taxable)} />
          <MiniStat label="Output tax" value={money(g3.outward.cgst + g3.outward.sgst + g3.outward.igst)} tone="amber" />
          <MiniStat label="Purchase tax recorded" value={money(g3.inward.purchaseTaxRecorded)} tone="green" />
          <MiniStat label="Indicative net amount" value={money(g3.payable.total)} tone={g3.payable.total > 0 ? 'amber' : 'green'} />
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-ink-200 p-4">
            <div className="flex items-center justify-between">
              <p className="text-sm font-bold text-ink-800">GSTR-1 · Outward supplies</p>
              <StatusBadge status={recent.find((f) => f.period === period && f.kind === 'GSTR1')?.status || 'DRAFT'} />
            </div>
            <p className="mt-1 text-xs text-ink-500">
              Due 11th of the following month · {gstr1(orgId, period).rows.length} invoices in period
            </p>
            <div className="mt-3 flex gap-2">
              <Link href={`/gst?tab=gstr1&period=${period}`} className="btn-secondary btn-sm">Review</Link>
              {canFile ? <FilingActions period={period} kind="GSTR1" /> : null}
            </div>
          </div>
          <div className="rounded-xl border border-ink-200 p-4">
            <div className="flex items-center justify-between">
              <p className="text-sm font-bold text-ink-800">GSTR-3B · Summary return</p>
              <StatusBadge status={recent.find((f) => f.period === period && f.kind === 'GSTR3B')?.status || 'DRAFT'} />
            </div>
            <p className="mt-1 text-xs text-ink-500">
              Due 20th of the following month · net tax {money(g3.payable.total)}
            </p>
            <div className="mt-3 flex gap-2">
              <Link href={`/gst?tab=gstr3b&period=${period}`} className="btn-secondary btn-sm">Review</Link>
              {canFile ? <FilingActions period={period} kind="GSTR3B" /> : null}
            </div>
          </div>
        </div>

        <div className="mt-4 rounded-xl border border-violet-200 bg-violet-50 p-4">
          <p className="flex items-center gap-1.5 text-sm font-bold text-violet-800">
            <Sparkles size={15} /> ITC health
          </p>
          <p className="mt-1 text-xs text-violet-700">
            Reconcile supplier invoices against GSTR-2B before claiming credit — unmatched claims invite notices.
          </p>
          <Link href={`/gst?tab=itc&period=${period}`} className="mt-2 inline-block text-xs font-bold text-violet-900 hover:underline">
            Run reconciliation →
          </Link>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="border-b border-ink-100 px-5 py-3.5">
          <h2 className="text-sm font-bold text-ink-800">Filing history</h2>
        </div>
        <ul className="divide-y divide-ink-100">
          {recent.map((f) => (
            <li key={`${f.period}-${f.kind}`} className="flex items-center justify-between px-5 py-3">
              <div>
                <p className="text-sm font-semibold text-ink-800">{periodLabel(f.period)}</p>
                <p className="text-[11px] text-ink-400">
                  {f.kind}{f.filed_at ? ` · filed ${fmtDate(f.filed_at)}` : ''}
                </p>
              </div>
              <StatusBadge status={f.status} />
            </li>
          ))}
          {!recent.length ? (
            <li className="px-5 py-8 text-center text-sm text-ink-400">No filings recorded yet.</li>
          ) : null}
        </ul>
      </Card>
    </div>
  );
}

function Gstr1View({ orgId, period, canFile }: { orgId: string; period: string; canFile: boolean }) {
  const g1 = gstr1(orgId, period);
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-3 text-sm">
          <SummaryPill label="B2B" count={g1.b2b.count} value={g1.b2b.invoice_value} />
          <SummaryPill label="B2C" count={g1.b2c.count} value={g1.b2c.invoice_value} />
          <SummaryPill label="Total taxable" count={g1.totals.count} value={g1.totals.taxable} />
        </div>
        {canFile ? <FilingActions period={period} kind="GSTR1" /> : null}
      </div>

      {g1.rows.length ? (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[820px]">
            <thead>
              <tr className="border-b border-ink-200">
                <th className="th">Invoice</th>
                <th className="th">Date</th>
                <th className="th">Customer</th>
                <th className="th">Type</th>
                <th className="th">POS</th>
                <th className="th text-right">Taxable</th>
                <th className="th text-right">CGST</th>
                <th className="th text-right">SGST</th>
                <th className="th text-right">IGST</th>
                <th className="th text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {g1.rows.map((r) => (
                <tr key={r.id} className="hover:bg-ink-50/70">
                  <td className="td">
                    <Link href={`/invoices/${r.id}`} className="font-semibold text-brand-700 hover:underline">{r.number}</Link>
                  </td>
                  <td className="td whitespace-nowrap">{fmtDate(r.date)}</td>
                  <td className="td">
                    <p className="font-medium text-ink-800">{r.customer_name}</p>
                    <p className="font-mono text-[11px] text-ink-400">{r.gstin || 'Unregistered'}</p>
                  </td>
                  <td className="td"><Badge tone={r.type === 'B2B' ? 'indigo' : 'blue'}>{r.type}</Badge></td>
                  <td className="td text-xs">{r.place_of_supply}</td>
                  <td className="td text-right tabular-nums">{money(r.taxable)}</td>
                  <td className="td text-right tabular-nums">{r.cgst ? money(r.cgst) : '—'}</td>
                  <td className="td text-right tabular-nums">{r.sgst ? money(r.sgst) : '—'}</td>
                  <td className="td text-right tabular-nums">{r.igst ? money(r.igst) : '—'}</td>
                  <td className="td text-right font-semibold tabular-nums">{money(r.total)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-ink-300 bg-ink-50 font-bold">
                <td className="td" colSpan={5}>Totals · {periodLabel(period)}</td>
                <td className="td text-right tabular-nums">{money(g1.totals.taxable)}</td>
                <td className="td text-right tabular-nums">{money(g1.totals.cgst)}</td>
                <td className="td text-right tabular-nums">{money(g1.totals.sgst)}</td>
                <td className="td text-right tabular-nums">{money(g1.totals.igst)}</td>
                <td className="td text-right tabular-nums">{money(g1.totals.invoice_value)}</td>
              </tr>
            </tfoot>
          </table>
        </Card>
      ) : (
        <EmptyState
          icon={<FileSpreadsheet size={38} />}
          title="No outward supplies in this period"
          body="Invoices marked Sent or Paid in this period appear here automatically."
        />
      )}
    </div>
  );
}

function Gstr3bView({ orgId, period, canFile }: { orgId: string; period: string; canFile: boolean }) {
  const g3 = gstr3b(orgId, period);
  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <Card className="p-5 lg:col-span-2">
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <p className="font-bold">Indicative calculation only — not a filing-ready GSTR-3B</p>
          <ul className="mt-1 list-disc space-y-1 pl-4">
            {g3.warnings.map((warning) => <li key={warning}>{warning}</li>)}
          </ul>
        </div>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-sm font-bold text-ink-800">3.1 · Outward supplies</h2>
          {canFile ? <FilingActions period={period} kind="GSTR3B" /> : null}
        </div>
        <table className="w-full">
          <thead>
            <tr className="border-b border-ink-200 bg-ink-50">
              <th className="th">Nature of supply</th>
              <th className="th text-right">Taxable value</th>
              <th className="th text-right">IGST</th>
              <th className="th text-right">CGST</th>
              <th className="th text-right">SGST</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-ink-100">
              <td className="td">Taxable outward supplies (B2B + B2C)</td>
              <td className="td text-right tabular-nums">{money(g3.outward.taxable)}</td>
              <td className="td text-right tabular-nums">{money(g3.outward.igst)}</td>
              <td className="td text-right tabular-nums">{money(g3.outward.cgst)}</td>
              <td className="td text-right tabular-nums">{money(g3.outward.sgst)}</td>
            </tr>
            <tr>
              <td className="td font-semibold">Total (3.1)</td>
              <td className="td text-right font-bold tabular-nums">{money(g3.outward.taxable)}</td>
              <td className="td text-right font-bold tabular-nums">{money(g3.outward.igst)}</td>
              <td className="td text-right font-bold tabular-nums">{money(g3.outward.cgst)}</td>
              <td className="td text-right font-bold tabular-nums">{money(g3.outward.sgst)}</td>
            </tr>
          </tbody>
        </table>

        <h2 className="mb-4 mt-8 text-sm font-bold text-ink-800">4 · Purchase tax recorded in books</h2>
        <table className="w-full">
          <thead>
            <tr className="border-b border-ink-200 bg-ink-50">
              <th className="th">Description</th>
              <th className="th text-right">Taxable value</th>
              <th className="th text-right">IGST</th>
              <th className="th text-right">CGST</th>
              <th className="th text-right">SGST</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-ink-100">
              <td className="td">Tax recorded on purchases (eligibility not verified)</td>
              <td className="td text-right tabular-nums">{money(g3.inward.taxable)}</td>
              <td className="td text-right tabular-nums">{money(g3.inward.igst)}</td>
              <td className="td text-right tabular-nums">{money(g3.inward.cgst)}</td>
              <td className="td text-right tabular-nums">{money(g3.inward.sgst)}</td>
            </tr>
            <tr>
              <td className="td font-semibold">Total purchase tax recorded (4)</td>
              <td className="td text-right font-bold tabular-nums">{money(g3.inward.taxable)}</td>
              <td className="td text-right font-bold tabular-nums">{money(g3.inward.igst)}</td>
              <td className="td text-right font-bold tabular-nums">{money(g3.inward.cgst)}</td>
              <td className="td text-right font-bold tabular-nums">{money(g3.inward.sgst)}</td>
            </tr>
          </tbody>
        </table>
      </Card>

      <div className="space-y-5">
        <Card className="p-5">
          <h3 className="text-sm font-bold text-ink-800">6.1 · Indicative tax position</h3>
          <dl className="mt-4 space-y-2.5 text-sm">
            <div className="flex justify-between"><dt className="text-ink-500">Output tax</dt><dd className="font-semibold tabular-nums">{money(g3.outward.cgst + g3.outward.sgst + g3.outward.igst)}</dd></div>
            <div className="flex justify-between"><dt className="text-ink-500">Assumed purchase-tax offset</dt><dd className="font-semibold tabular-nums text-emerald-600">−{money(g3.payable.itcOffset)}</dd></div>
            <div className="flex justify-between border-t border-ink-200 pt-2.5 text-base font-black">
              <dt>Indicative net amount</dt><dd className={`tabular-nums ${g3.payable.total > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>{money(g3.payable.total)}</dd>
            </div>
          </dl>
          <div className={`mt-4 flex items-start gap-2 rounded-lg p-3 text-xs ${
            g3.payable.total > 0 ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-800'
          }`}>
            {g3.payable.total > 0 ? <AlertTriangle size={14} className="mt-0.5 shrink-0" /> : <CheckCircle2 size={14} className="mt-0.5 shrink-0" />}
            {g3.payable.total > 0
              ? `The current estimate is ₹${num(g3.payable.total)}. Verify eligible credits, utilisation and statutory liability before making any payment.`
              : 'The simplified estimate is zero. This does not confirm that no statutory payment is due.'}
          </div>
        </Card>
        <Card className="p-5 text-xs text-ink-500">
          <p className="font-bold text-ink-700 mb-1.5">Notes</p>
          <ul className="space-y-1 list-disc pl-4">
            <li>Values are derived from invoices and purchase entries recorded in this workspace.</li>
            <li>Reverse charge supplies are excluded from 3.1 in this build.</li>
            <li>Blocked credits, reversals and statutory ITC eligibility are not calculated in this build.</li>
          </ul>
        </Card>
      </div>
    </div>
  );
}

function ItcReportView({ orgId, period }: { orgId: string; period: string }) {
  const itc = itcReconciliation(orgId, period);
  return <ItcReport report={plain(itc) as never} />;
}

function MiniStat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  const cls =
    tone === 'green' ? 'text-emerald-600' : tone === 'red' ? 'text-rose-600' : tone === 'amber' ? 'text-amber-600' : 'text-ink-900';
  return (
    <div className="rounded-lg bg-ink-50 px-3.5 py-3">
      <p className="text-[10px] font-bold uppercase tracking-wide text-ink-400">{label}</p>
      <p className={`mt-0.5 text-lg font-black tabular-nums ${cls}`}>{value}</p>
    </div>
  );
}

function SummaryPill({ label, count, value }: { label: string; count: number; value: number }) {
  return (
    <div className="rounded-lg border border-ink-200 bg-white px-3.5 py-2">
      <p className="text-[10px] font-bold uppercase tracking-wide text-ink-400">
        {label} · {count} inv
      </p>
      <p className="text-sm font-black tabular-nums text-ink-800">{money(value)}</p>
    </div>
  );
}
