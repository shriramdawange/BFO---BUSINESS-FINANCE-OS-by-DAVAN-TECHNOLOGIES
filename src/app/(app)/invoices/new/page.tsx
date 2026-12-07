import { db } from '@/lib/db';
import { getAuth, resolveOrgId } from '@/lib/auth';
import { ensureSeeded } from '@/lib/bootstrap';
import { redirect } from 'next/navigation';
import InvoiceForm from '@/components/invoice-form';
import { plain } from '@/lib/plain';

export const dynamic = 'force-dynamic';

export default async function NewInvoicePage() {
  await ensureSeeded();
  const auth = await getAuth();
  if (!auth) redirect('/login');
  const orgId = await resolveOrgId(auth, new URL('/invoices/new', 'http://internal'));
  if (!orgId) redirect('/dashboard');

  const org = db
    .prepare('SELECT state_code, state_name FROM organizations WHERE id = ?')
    .get(orgId) as { state_code: string; state_name: string };

  const customers = db
    .prepare('SELECT id, name, gstin, state_code, state_name FROM customers WHERE org_id = ? ORDER BY name')
    .all(orgId) as Array<{ id: string; name: string; gstin: string | null; state_code: string; state_name: string }>;

  const products = db
    .prepare(
      `SELECT p.id, p.sku, p.name, p.hsn_code, p.unit, p.gst_rate, p.sale_price,
              COALESCE((SELECT SUM(qty) FROM inventory_levels il WHERE il.product_id = p.id), 0) AS stock
       FROM products p WHERE p.org_id = ? AND p.status = 'ACTIVE' ORDER BY p.name`,
    )
    .all(orgId) as Array<{
    id: string;
    sku: string;
    name: string;
    hsn_code: string | null;
    unit: string;
    gst_rate: number;
    sale_price: number;
    stock: number;
  }>;

  return (
    <InvoiceForm
      customers={plain(customers)}
      products={plain(products)}
      orgState={{ code: org.state_code, name: org.state_name }}
    />
  );
}
