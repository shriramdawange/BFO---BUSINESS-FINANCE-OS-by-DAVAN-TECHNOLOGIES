import { destroySession } from '@/lib/auth';
import { json, assertSameOrigin } from '@/lib/api';

export async function POST(req: Request) {
  const originError = assertSameOrigin(req);
  if (originError) return originError;
  await destroySession();
  return json({ ok: true });
}
