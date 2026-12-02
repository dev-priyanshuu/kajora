import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { SignJWT, jwtVerify } from 'jose';
import bcrypt from 'bcryptjs';
import { all, get, run } from './db';
import { authSecret } from './settings';

const COOKIE = 'admin_session';
const secret = async () => new TextEncoder().encode(await authSecret());

export interface Admin { id: number; email: string; is_default: number }

export async function createSession(adminId: number) {
  const token = await new SignJWT({ sub: String(adminId) })
    .setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime('7d').sign(await secret());
  (await cookies()).set(COOKIE, token, {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production' && process.env.INSECURE_COOKIES !== '1',
    path: '/', maxAge: 7 * 24 * 3600,
  });
}
export async function destroySession() { (await cookies()).delete(COOKIE); }

export async function currentAdmin(): Promise<Admin | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, await secret());
    return (await get<Admin>('SELECT id, email, is_default FROM admins WHERE id = ?', Number(payload.sub))) ?? null;
  } catch { return null; }
}

export async function requireAdminPage(): Promise<Admin> {
  const a = await currentAdmin();
  if (!a) redirect('/admin/login');
  return a;
}
export const requireAdminApi = currentAdmin;

export async function verifyLogin(email: string, password: string): Promise<Admin | null> {
  const row = await get<Admin & { password_hash: string }>('SELECT * FROM admins WHERE email = ?', email.trim().toLowerCase());
  const ok = bcrypt.compareSync(password, row?.password_hash ?? '$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalid.');
  return row && ok ? { id: row.id, email: row.email, is_default: row.is_default } : null;
}

/** DB-backed rate limiter (works across serverless instances). Returns false when the limit is exceeded. */
export async function rateLimit(key: string, max: number, windowMs: number): Promise<boolean> {
  const now = Date.now();
  await run('DELETE FROM hits WHERE key = ? AND at < ?', key, now - windowMs);
  const rows = await all<{ n: number }>('SELECT COUNT(*)::int AS n FROM hits WHERE key = ?', key);
  if ((rows[0]?.n ?? 0) >= max) return false;
  await run('INSERT INTO hits (key, at) VALUES (?, ?)', key, now);
  return true;
}
export function clientIp(req: Request): string {
  return req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
}
