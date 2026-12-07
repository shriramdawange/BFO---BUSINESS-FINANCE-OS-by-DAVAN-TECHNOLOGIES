import { getAuth } from '@/lib/auth';
import { ensureSeeded } from '@/lib/bootstrap';
import { redirect } from 'next/navigation';
import ProductForm from '@/components/product-form';

export const dynamic = 'force-dynamic';

export default async function NewProductPage() {
  await ensureSeeded();
  const auth = await getAuth();
  if (!auth) redirect('/login');
  return <ProductForm />;
}
