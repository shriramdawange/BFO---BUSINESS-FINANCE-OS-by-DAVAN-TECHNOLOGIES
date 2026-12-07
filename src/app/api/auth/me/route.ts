import { getAuth } from '@/lib/auth';
import { json, err } from '@/lib/api';

export async function GET() {
  const auth = await getAuth();
  if (!auth) return err('Not authenticated', 401);
  return json(auth);
}
