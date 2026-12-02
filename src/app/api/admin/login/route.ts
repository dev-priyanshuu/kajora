import { NextResponse } from 'next/server';
import { clientIp, createSession, rateLimit, verifyLogin } from '@/lib/auth';

export async function POST(req: Request) {
  if (!(await rateLimit(`login:${clientIp(req)}`, 8, 15 * 60_000)))
    return NextResponse.json({ error: 'Too many attempts. Try again in a few minutes.' }, { status: 429 });
  const { email, password } = await req.json().catch(() => ({}));
  const admin = typeof email === 'string' && typeof password === 'string' ? await verifyLogin(email, password) : null;
  if (!admin) return NextResponse.json({ error: 'Invalid email or password.' }, { status: 401 });
  await createSession(admin.id);
  return NextResponse.json({ ok: true });
}
