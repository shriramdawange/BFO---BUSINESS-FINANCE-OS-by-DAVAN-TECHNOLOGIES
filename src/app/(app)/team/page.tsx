import { db } from '@/lib/db';
import { getAuth, resolveOrgId } from '@/lib/auth';
import { ensureSeeded } from '@/lib/bootstrap';
import { PageHeader, Card, Badge } from '@/components/ui';
import { TeamManager } from '@/components/team-manager';
import { AuditTrail } from '@/components/audit-trail';
import { ShieldCheck, Users } from 'lucide-react';
import { plain } from '@/lib/plain';

export const dynamic = 'force-dynamic';

export default async function TeamPage() {
  await ensureSeeded();
  const auth = await getAuth();
  if (!auth) return null;
  const orgId = await resolveOrgId(auth, new URL('/team', 'http://internal'));
  if (!orgId) return null;

  const org = db.prepare('SELECT name FROM organizations WHERE id = ?').get(orgId) as { name: string };
  const members = db
    .prepare(
      `SELECT m.id, m.role, m.created_at, u.id AS user_id, u.name, u.email, u.title, u.type
       FROM memberships m JOIN users u ON u.id = m.user_id
       WHERE m.org_id = ?
       ORDER BY CASE m.role WHEN 'OWNER' THEN 0 WHEN 'MANAGER' THEN 1 WHEN 'STAFF' THEN 2 ELSE 3 END, u.name`,
    )
    .all(orgId) as Array<Record<string, any>>;

  const audit = db
    .prepare(
      `SELECT id, user_name, action, entity, entity_id, details, created_at
       FROM audit_logs WHERE org_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 100`,
    )
    .all(orgId) as Array<Record<string, any>>;

  return (
    <div>
      <PageHeader
        title="Team & audit trail"
        subtitle={`${org.name} · ${members.length} member${members.length === 1 ? '' : 's'} · role-based permissions with a complete action history`}
        actions={
          <Badge tone="indigo">
            <ShieldCheck size={11} /> Immutable log
          </Badge>
        }
      />

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="overflow-hidden">
          <div className="flex items-center gap-2 border-b border-ink-100 px-5 py-3.5">
            <Users size={15} className="text-brand-600" />
            <h2 className="text-sm font-bold text-ink-800">Members & roles</h2>
          </div>
          <TeamManager members={plain(members) as never} currentUserId={auth.user.id} />
        </Card>

        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-ink-100 px-5 py-3.5">
            <div className="flex items-center gap-2">
              <ShieldCheck size={15} className="text-violet-600" />
              <h2 className="text-sm font-bold text-ink-800">Audit trail</h2>
            </div>
            <span className="text-[11px] text-ink-400">latest 100 events</span>
          </div>
          <AuditTrail entries={plain(audit) as never} />
        </Card>
      </div>

      <Card className="mt-5 p-5">
        <h3 className="text-sm font-bold text-ink-800">Permission matrix</h3>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-ink-200 text-left text-xs uppercase tracking-wide text-ink-500">
                <th className="py-2 pr-4">Capability</th>
                <th className="py-2 px-3 text-center">Owner</th>
                <th className="py-2 px-3 text-center">Manager</th>
                <th className="py-2 px-3 text-center">Staff</th>
                <th className="py-2 px-3 text-center">Accountant</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100 text-ink-700">
              {[
                ['Create/send invoices & payments', true, true, true, true],
                ['Manage products, stock & purchases', true, true, true, true],
                ['View reports & AI insights', true, true, true, true],
                ['Accounting, GST & ITC tools', true, true, false, true],
                ['Team management & settings', true, false, false, true],
                ['Professional console on client books', false, false, false, true],
              ].map(([cap, ...perms]) => (
                <tr key={cap as string}>
                  <td className="py-2.5 pr-4 font-medium">{cap as string}</td>
                  {(perms as boolean[]).map((p, i) => (
                    <td key={i} className="py-2.5 px-3 text-center">
                      {p ? <span className="text-emerald-600 font-bold">✓</span> : <span className="text-ink-300">—</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
