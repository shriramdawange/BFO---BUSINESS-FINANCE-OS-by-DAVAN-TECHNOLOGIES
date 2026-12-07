import { db } from '@/lib/db';
import { getAuth, resolveOrgId } from '@/lib/auth';
import { ensureSeeded } from '@/lib/bootstrap';
import { redirect } from 'next/navigation';
import PurchaseForm from '@/components/purchase-form';
import { plain } from '@/lib/plain';

export const dynamic = 'force-dynamic';

export default async function NewPurchasePage() {
  await ensureSeeded();
  const auth = await getAuth();
  if (!auth) redirect('/login');
  const orgId = await resolveOrgId(auth, new URL('/purchases/new', 'http://internal'));
  if (!orgId) redirect('/dashboard');

  const org = db
    .prepare('SELECT state_code, state_name FROM organizations WHERE id = ?')
    .get(orgId) as { state_code: string; state_name: string };

  const suppliers = db
    .prepare('SELECT id, name, gstin, state_code, state_name FROM suppliers WHERE org_id = ? ORDER BY name')
    .all(orgId) as Array<{ id: string; name: string; gstin: string | null; state_code: string; state_name: string }>;

  const products = db
    .prepare(
      `SELECT id, sku, name, hsn_code, unit, gst_rate, purchase_price
       FROM products WHERE org_id = ? AND status = 'ACTIVE' ORDER BY name`,
    )
    .all(orgId) as Array<{
    id: string;
    sku: string;
    name: string;
    hsn_code: string | null;
    unit: string;
    gst_rate: number;
    purchase_price: number;
  }>;

  return <PurchaseForm suppliers={plain(suppliers)} products={plain(products)} orgState={{ code: org.state_code, name: org.state_name }} />;
}
