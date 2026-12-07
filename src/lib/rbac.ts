/**
 * Role-based access control for the two workspaces:
 *  - Business Application: OWNER / MANAGER / STAFF
 *  - Professional Services Console: ACCOUNTANT (external professional)
 */

export type Role = 'OWNER' | 'MANAGER' | 'STAFF' | 'ACCOUNTANT';

export type Action =
  // Sales
  | 'invoice:view'
  | 'invoice:create'
  | 'invoice:edit'
  | 'invoice:delete'
  | 'payment:record'
  // Purchases
  | 'purchase:view'
  | 'purchase:create'
  | 'purchase:delete'
  // Catalogue
  | 'product:manage'
  | 'inventory:manage'
  // Parties
  | 'party:manage'
  // Accounting
  | 'accounting:view'
  | 'journal:create'
  // GST
  | 'gst:view'
  | 'gst:file'
  // AI
  | 'insights:view'
  // Console
  | 'console:access'
  | 'task:manage'
  // Admin
  | 'team:manage'
  | 'settings:manage'
  | 'audit:view'
  | 'reports:view';

const OWNER_ALL: Action[] = [
  'invoice:view', 'invoice:create', 'invoice:edit', 'invoice:delete', 'payment:record',
  'purchase:view', 'purchase:create', 'purchase:delete',
  'product:manage', 'inventory:manage', 'party:manage',
  'accounting:view', 'journal:create', 'gst:view', 'gst:file',
  'insights:view', 'console:access', 'task:manage',
  'team:manage', 'settings:manage', 'audit:view', 'reports:view',
];

const MATRIX: Record<Role, Set<Action>> = {
  OWNER: new Set(OWNER_ALL),
  MANAGER: new Set<Action>(
    OWNER_ALL.filter((a) => !['team:manage', 'settings:manage'].includes(a)),
  ),
  STAFF: new Set<Action>([
    'invoice:view', 'invoice:create', 'invoice:edit', 'payment:record',
    'purchase:view', 'purchase:create',
    'product:manage', 'inventory:manage', 'party:manage',
    'insights:view', 'reports:view',
  ]),
  // External professionals can review and work on assigned client books,
  // but must not control the client's users, business settings or source documents.
  ACCOUNTANT: new Set<Action>([
    'invoice:view',
    'purchase:view',
    'accounting:view',
    'journal:create',
    'gst:view',
    'gst:file',
    'insights:view',
    'console:access',
    'task:manage',
    'audit:view',
    'reports:view',
  ]),
};

export function can(role: string | null | undefined, action: Action): boolean {
  if (!role) return false;
  const set = MATRIX[role as Role];
  return set ? set.has(action) : false;
}

export const ROLE_LABELS: Record<Role, string> = {
  OWNER: 'Owner',
  MANAGER: 'Manager',
  STAFF: 'Staff',
  ACCOUNTANT: 'Accountant (Professional)',
};

export const ROLE_SCOPES: Record<Role, string> = {
  OWNER: 'Full control including team, settings and compliance',
  MANAGER: 'Day-to-day operations, reports and compliance',
  STAFF: 'Billing, catalogue and purchases',
  ACCOUNTANT: 'Full books access on assigned client accounts',
};
