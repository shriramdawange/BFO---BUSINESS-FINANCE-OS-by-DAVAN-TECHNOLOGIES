import { db } from '@/lib/db';
import { getAuth, resolveOrgId } from '@/lib/auth';
import { ensureSeeded } from '@/lib/bootstrap';
import { PageHeader, Card, Badge } from '@/components/ui';
import { SettingsForm } from '@/components/settings-form';
import { PlanCard } from '@/components/plan-card';
import { planSnapshot } from '@/lib/plans';
import { ResetDemo } from '@/components/reset-demo';
import { Building2, Landmark, ReceiptText, ShieldCheck } from 'lucide-react';
import { plain } from '@/lib/plain';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  await ensureSeeded();
  const auth = await getAuth();
  if (!auth) return null;
  const orgId = await resolveOrgId(auth, new URL('/settings', 'http://internal'));
  if (!orgId) return null;

  const org = db.prepare('SELECT * FROM organizations WHERE id = ?').get(orgId) as Record<string, any>;
  const stats = db
    .prepare(
      `SELECT
        (SELECT COUNT(*) FROM invoices WHERE org_id = ?) invoices,
        (SELECT COUNT(*) FROM purchases WHERE org_id = ?) purchases,
        (SELECT COUNT(*) FROM journal_entries WHERE org_id = ?) journal,
        (SELECT COUNT(*) FROM products WHERE org_id = ?) products,
        (SELECT COUNT(*) FROM memberships WHERE org_id = ?) members`,
    )
    .get(orgId, orgId, orgId, orgId, orgId) as Record<string, number>;

  return (
    <div className="max-w-4xl">
      <PageHeader
        title="Workspace settings"
        subtitle="Business profile, GST identity, invoicing defaults and banking details — these flow into invoices, returns and reports."
        actions={<Badge tone="indigo"><ShieldCheck size={11} /> Owner access</Badge>}
      />

      <div className="mb-5">
        <PlanCard snapshot={plain(planSnapshot(orgId)) as never} canManage />
      </div>

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Mini icon={<ReceiptText size={15} />} label="Invoices" value={String(stats.invoices)} />
        <Mini icon={<Landmark size={15} />} label="Purchases" value={String(stats.purchases)} />
        <Mini icon={<ShieldCheck size={15} />} label="Journal entries" value={String(stats.journal)} />
        <Mini icon={<Building2 size={15} />} label="Products" value={String(stats.products)} />
        <Mini icon={<ShieldCheck size={15} />} label="Members" value={String(stats.members)} />
      </div>

      <SettingsForm org={plain(org) as never} />

      <Card className="mt-5 border-rose-200 p-5">
        <h2 className="flex items-center gap-2 text-sm font-bold text-rose-800">
          <ShieldCheck size={15} /> Danger zone
        </h2>
        <p className="mt-1 text-xs text-ink-500">
          Resetting restores the full demo dataset (3 workspaces, invoices, GST history, journals). This cannot be undone.
        </p>
        <div className="mt-3">
          <ResetDemo />
        </div>
      </Card>
    </div>
  );
}

function Mini({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <Card className="flex items-center gap-2.5 p-3.5">
      <div className="rounded-lg bg-ink-50 p-2 text-ink-500">{icon}</div>
      <div>
        <p className="text-lg font-black leading-tight tabular-nums">{value}</p>
        <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-400">{label}</p>
      </div>
    </Card>
  );
}
