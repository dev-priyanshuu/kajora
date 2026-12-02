import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { requireAdminApi } from '@/lib/auth';
import { get, run } from '@/lib/db';

export async function POST(req: Request) {
  const admin = await requireAdminApi();
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { current, next, email } = await req.json().catch(() => ({}));
  const row = await get<{ password_hash: string }>('SELECT password_hash FROM admins WHERE id = ?', admin.id);
  if (typeof current !== 'string' || !row || !bcrypt.compareSync(current, row.password_hash))
    return NextResponse.json({ error: 'Current password is incorrect.' }, { status: 400 });
  if (typeof next !== 'string' || next.length < 8) return NextResponse.json({ error: 'New password must be at least 8 characters.' }, { status: 400 });
  if (next === 'Admin@123') return NextResponse.json({ error: 'Please choose a different password than the default.' }, { status: 400 });
  if (typeof email === 'string' && email.trim() && email.trim().toLowerCase() !== admin.email) {
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return NextResponse.json({ error: 'Invalid email.' }, { status: 400 });
    await run('UPDATE admins SET email = ? WHERE id = ?', email.trim().toLowerCase(), admin.id);
  }
  await run('UPDATE admins SET password_hash = ?, is_default = 0 WHERE id = ?', bcrypt.hashSync(next, 10), admin.id);
  return NextResponse.json({ ok: true });
}
