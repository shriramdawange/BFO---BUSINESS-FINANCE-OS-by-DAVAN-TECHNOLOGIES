import { db } from '@/lib/db';
import { getAuth, resolveOrgId, roleFor } from '@/lib/auth';
import { ensureSeeded } from '@/lib/bootstrap';
import { trialBalance, profitAndLoss, balanceSheet, accountLedger, listJournal } from '@/lib/reports';
import { money, num, fmtDate, compactMoney } from '@/lib/format';
import { PageHeader, Card, Tabs, Badge, EmptyState } from '@/components/ui';
import { JournalPost } from '@/components/journal-post';
import { LedgerPicker } from '@/components/ledger-picker';
import { Calculator, Scale, BookOpenCheck, ScrollText, Landmark } from 'lucide-react';
import Link from 'next/link';
import { plain } from '@/lib/plain';

export const dynamic = 'force-dynamic';

const TABS = [
  { id: 'overview', label: 'Journal' },
  { id: 'ledger', label: 'Ledger' },
  { id: 'trial', label: 'Trial balance' },
  { id: 'pnl', label: 'P&L statement' },
  { id: 'bs', label: 'Balance sheet' },
];

export default async function AccountingPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; account?: string }>;
}) {
  await ensureSeeded();
  const auth = await getAuth();
  if (!auth) return null;
  const orgId = await resolveOrgId(auth, new URL('/accounting', 'http://internal'));
  if (!orgId) return null;
  const role = roleFor(auth, orgId);
  const sp = await searchParams;
  const tab = TABS.some((t) => t.id === (sp.tab || 'overview')) ? sp.tab || 'overview' : 'overview';

  const org = db.prepare('SELECT name FROM organizations WHERE id = ?').get(orgId) as { name: string };

  if (tab === 'overview') {
    const entries = listJournal(orgId, { limit: 120 });
    return (
      <div>
        <PageHeader
          title="Accounting"
          subtitle={`${org.name} · double-entry journal — every business event posts a balanced entry`}
          actions={role && ['OWNER', 'MANAGER', 'ACCOUNTANT'].includes(role) ? <JournalPost /> : null}
        />
        <Tabs tabs={TABS} active="overview" basePath="/accounting" />
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[760px]">
            <thead>
              <tr className="border-b border-ink-200">
                <th className="th">Date</th>
                <th className="th">Memo</th>
                <th className="th">Lines</th>
                <th className="th text-right">Amount</th>
                <th className="th">Source</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {entries.map((e) => (
                <tr key={e.id} className="hover:bg-ink-50/70 align-top">
                  <td className="td whitespace-nowrap">{fmtDate(e.entry_date)}</td>
                  <td className="td font-medium text-ink-800">{e.memo}</td>
                  <td className="td">
                    <div className="space-y-0.5 text-xs">
                      {e.lines.map((l, i) => (
                        <p key={i} className="flex gap-2">
                          <span className="w-40 truncate text-ink-600">{l.code} {l.name}</span>
                          {Number(l.debit) > 0 ? (
                            <span className="tabular-nums text-ink-800">Dr {money(l.debit)}</span>
                          ) : (
                            <span className="tabular-nums text-ink-500">Cr {money(l.credit)}</span>
                          )}
                        </p>
                      ))}
                    </div>
                  </td>
                  <td className="td text-right font-semibold tabular-nums">{money(e.total_debit)}</td>
                  <td className="td">
                    <Badge tone={e.ref_type === 'MANUAL' ? 'gray' : e.ref_type === 'REVERSAL' ? 'red' : 'indigo'}>
                      {e.ref_type || '—'}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!entries.length ? <EmptyState icon={<ScrollText size={36} />} title="No journal entries" /> : null}
        </Card>
      </div>
    );
  }

  if (tab === 'ledger') {
    const accounts = db
      .prepare('SELECT id, code, name, type FROM accounts WHERE org_id = ? AND is_active = 1 ORDER BY code')
      .all(orgId) as Array<{ id: string; code: string; name: string; type: string }>;
    const selected = accounts.find((a) => a.id === sp.account) || accounts[0];
    const rows = selected ? accountLedger(orgId, selected.id) : [];

    return (
      <div>
        <PageHeader
          title="General ledger"
          subtitle="Drill into any account — running balance from the journal"
        />
        <Tabs tabs={TABS} active="ledger" basePath="/accounting" />
        <Card className="mb-4 p-4 no-print">
          <label className="label">Account</label>
          <LedgerPicker accounts={plain(accounts) as never} selectedId={selected?.id || ''} />
        </Card>
        <Card className="overflow-x-auto">
          <div className="border-b border-ink-100 px-5 py-3.5 flex items-center justify-between">
            <h2 className="text-sm font-bold text-ink-800">
              {selected ? `${selected.code} · ${selected.name}` : '—'}
            </h2>
            <Badge>{selected?.type}</Badge>
          </div>
          <table className="w-full min-w-[640px]">
            <thead>
              <tr className="border-b border-ink-200 bg-ink-50">
                <th className="th">Date</th>
                <th className="th">Memo</th>
                <th className="th text-right">Debit</th>
                <th className="th text-right">Credit</th>
                <th className="th text-right">Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {rows.map((r, i) => (
                <tr key={i} className="hover:bg-ink-50/70">
                  <td className="td whitespace-nowrap">{fmtDate(r.date)}</td>
                  <td className="td">
                    {r.memo}
                    <span className="ml-2 text-[10px] uppercase text-ink-400">{r.ref_type}</span>
                  </td>
                  <td className="td text-right tabular-nums">{r.debit ? money(r.debit) : ''}</td>
                  <td className="td text-right tabular-nums">{r.credit ? money(r.credit) : ''}</td>
                  <td className="td text-right font-semibold tabular-nums">{money(r.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length ? (
            <EmptyState icon={<BookOpenCheck size={36} />} title="No entries for this account" />
          ) : null}
        </Card>
      </div>
    );
  }

  if (tab === 'trial') {
    const tb = trialBalance(orgId);
    return (
      <div>
        <PageHeader
          title="Trial balance"
          subtitle={`As of today · ${tb.balanced ? '✓ books balance' : '✗ out of balance'}`}
          actions={<Badge tone={tb.balanced ? 'green' : 'red'}>{tb.balanced ? 'Balanced' : 'Check books'}</Badge>}
        />
        <Tabs tabs={TABS} active="trial" basePath="/accounting" />
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[600px]">
            <thead>
              <tr className="border-b border-ink-200">
                <th className="th">Code</th>
                <th className="th">Account</th>
                <th className="th">Type</th>
                <th className="th text-right">Debit</th>
                <th className="th text-right">Credit</th>
                <th className="th text-right">Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {tb.lines.filter((l) => l.debit !== 0 || l.credit !== 0).map((l) => (
                <tr key={l.account_id} className="hover:bg-ink-50/70">
                  <td className="td font-mono">{l.code}</td>
                  <td className="td font-medium text-ink-800">{l.name}</td>
                  <td className="td"><Badge tone={l.type === 'ASSET' || l.type === 'INCOME' ? 'blue' : 'violet'}>{l.type}</Badge></td>
                  <td className="td text-right tabular-nums">{l.debit ? money(l.debit) : '—'}</td>
                  <td className="td text-right tabular-nums">{l.credit ? money(l.credit) : '—'}</td>
                  <td className="td text-right font-semibold tabular-nums">{money(l.balance)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-ink-300 bg-ink-50 font-black">
                <td className="td" colSpan={3}>Totals</td>
                <td className="td text-right tabular-nums">{money(tb.totalDebit)}</td>
                <td className="td text-right tabular-nums">{money(tb.totalCredit)}</td>
                <td className="td text-right">{tb.balanced ? '✓' : '✗'}</td>
              </tr>
            </tfoot>
          </table>
        </Card>
      </div>
    );
  }

  if (tab === 'pnl') {
    const pl = profitAndLoss(orgId);
    const margin = pl.totalIncome > 0 ? (pl.netProfit / pl.totalIncome) * 100 : 0;
    return (
      <div>
        <PageHeader
          title="Profit & loss"
          subtitle="All time · income statement from the general ledger"
          actions={
            <Badge tone={pl.netProfit >= 0 ? 'green' : 'red'}>
              Net {pl.netProfit >= 0 ? 'profit' : 'loss'} {money(Math.abs(pl.netProfit))}
            </Badge>
          }
        />
        <Tabs tabs={TABS} active="pnl" basePath="/accounting" />
        <div className="grid gap-5 md:grid-cols-3">
          <Card className="p-5 md:col-span-2">
            <h2 className="mb-4 flex items-center gap-2 text-sm font-bold text-ink-800">
              <Landmark size={15} className="text-brand-600" /> Statement
            </h2>
            <table className="w-full">
              <tbody>
                <tr className="border-b border-ink-200">
                  <td className="py-2 text-xs font-bold uppercase tracking-wide text-ink-500" colSpan={2}>Income</td>
                </tr>
                {pl.income.map((r) => (
                  <tr key={r.code}>
                    <td className="py-2 text-sm text-ink-600">{r.code} · {r.name}</td>
                    <td className="py-2 text-right text-sm font-semibold tabular-nums">{money(r.amount)}</td>
                  </tr>
                ))}
                <tr className="border-b border-t border-ink-200">
                  <td className="py-2.5 font-bold text-ink-900">Total income</td>
                  <td className="py-2.5 text-right font-black tabular-nums">{money(pl.totalIncome)}</td>
                </tr>
                <tr className="pt-3 border-b border-ink-200">
                  <td className="pb-2 pt-4 text-xs font-bold uppercase tracking-wide text-ink-500" colSpan={2}>Expenses</td>
                </tr>
                {pl.expense.map((r) => (
                  <tr key={r.code}>
                    <td className="py-2 text-sm text-ink-600">{r.code} · {r.name}</td>
                    <td className="py-2 text-right text-sm font-semibold tabular-nums">({money(r.amount)})</td>
                  </tr>
                ))}
                <tr className="border-t border-ink-200">
                  <td className="py-2.5 font-bold text-ink-900">Total expenses</td>
                  <td className="py-2.5 text-right font-black tabular-nums">({money(pl.totalExpense)})</td>
                </tr>
                <tr className="border-t-2 border-ink-300">
                  <td className="py-3 text-base font-black text-ink-900">
                    {pl.netProfit >= 0 ? 'Net profit' : 'Net loss'}
                  </td>
                  <td className={`py-3 text-right text-base font-black tabular-nums ${pl.netProfit >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                    {money(Math.abs(pl.netProfit))}
                  </td>
                </tr>
              </tbody>
            </table>
          </Card>
          <div className="space-y-5">
            <Card className="p-5">
              <p className="text-xs font-semibold uppercase text-ink-500">Net margin</p>
              <p className={`mt-1 text-3xl font-black ${margin >= 10 ? 'text-emerald-600' : margin >= 0 ? 'text-amber-600' : 'text-rose-600'}`}>
                {num(margin, 1)}%
              </p>
              <p className="mt-1 text-xs text-ink-400">profit ÷ income</p>
            </Card>
            <Card className="p-5">
              <p className="text-xs font-semibold uppercase text-ink-500">Run-rate</p>
              <p className="mt-1 text-xl font-black">{compactMoney(pl.totalIncome)}</p>
              <p className="text-xs text-ink-400">lifetime income booked</p>
            </Card>
            <Link href="/insights" className="btn-secondary w-full text-sm">
              AI insights on these numbers →
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // balance sheet
  const bs = balanceSheet(orgId);
  return (
    <div>
      <PageHeader
        title="Balance sheet"
        subtitle="Assets = liabilities + equity · verified against the journal"
        actions={<Badge tone={bs.balanced ? 'green' : 'red'}>{bs.balanced ? 'Balanced' : 'Imbalance detected'}</Badge>}
      />
      <Tabs tabs={TABS} active="bs" basePath="/accounting" />
      <div className="grid gap-5 md:grid-cols-2">
        <Card className="p-5">
          <h2 className="mb-4 flex items-center gap-2 text-sm font-bold text-ink-800">
            <Scale size={15} className="text-sky-600" /> Assets
          </h2>
          <table className="w-full">
            <tbody>
              {bs.assets.map((r) => (
                <tr key={r.code} className="border-b border-ink-100">
                  <td className="py-2.5 text-sm text-ink-600">{r.code} · {r.name}</td>
                  <td className="py-2.5 text-right text-sm font-semibold tabular-nums">{money(r.amount)}</td>
                </tr>
              ))}
              <tr className="border-t-2 border-ink-300">
                <td className="py-3 font-black">Total assets</td>
                <td className="py-3 text-right font-black tabular-nums">{money(bs.totalAssets)}</td>
              </tr>
            </tbody>
          </table>
        </Card>
        <div className="space-y-5">
          <Card className="p-5">
            <h2 className="mb-4 text-sm font-bold text-ink-800">Liabilities</h2>
            <table className="w-full">
              <tbody>
                {bs.liabilities.map((r) => (
                  <tr key={r.code} className="border-b border-ink-100">
                    <td className="py-2 text-sm text-ink-600">{r.code} · {r.name}</td>
                    <td className="py-2 text-right text-sm font-semibold tabular-nums">{money(r.amount)}</td>
                  </tr>
                ))}
                <tr className="border-t border-ink-200">
                  <td className="py-2 font-bold">Total liabilities</td>
                  <td className="py-2 text-right font-bold tabular-nums">{money(bs.totalLiabilities)}</td>
                </tr>
              </tbody>
            </table>
          </Card>
          <Card className="p-5">
            <h2 className="mb-4 text-sm font-bold text-ink-800">Equity</h2>
            <table className="w-full">
              <tbody>
                {bs.equity.map((r) => (
                  <tr key={r.code} className="border-b border-ink-100">
                    <td className="py-2 text-sm text-ink-600">{r.code} · {r.name}</td>
                    <td className="py-2 text-right text-sm font-semibold tabular-nums">{money(r.amount)}</td>
                  </tr>
                ))}
                <tr className="border-t-2 border-ink-300">
                  <td className="py-3 font-black">Total equity</td>
                  <td className="py-3 text-right font-black tabular-nums">{money(bs.totalEquity)}</td>
                </tr>
              </tbody>
            </table>
          </Card>
          <Card className={`p-5 ${bs.balanced ? 'border-emerald-200 bg-emerald-50/60' : 'border-rose-200 bg-rose-50'}`}>
            <p className={`text-sm font-bold ${bs.balanced ? 'text-emerald-800' : 'text-rose-800'}`}>
              <Calculator size={14} className="inline mr-1" />
              L + E {money(bs.totalLiabilities + bs.totalEquity)} = Assets {money(bs.totalAssets)}
            </p>
          </Card>
        </div>
      </div>
    </div>
  );
}
