import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { SignJWT, jwtVerify } from 'jose';
import bcrypt from 'bcryptjs';
import { get } from './db';
import { authSecret } from './settings';

const COOKIE = 'admin_session';
const enc = () => new TextEncoder().encode(authSecret());

export interface Admin { id: number; email: string; is_default: number }

export async function createSession(adminId: number) {
  const token = await new SignJWT({ sub: String(adminId) })
    .setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime('7d').sign(enc());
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
    const { payload } = await jwtVerify(token, enc());
    return get<Admin>('SELECT id, email, is_default FROM admins WHERE id = ?', Number(payload.sub)) ?? null;
  } catch { return null; }
}

/** For server components/pages. */
export async function requireAdminPage(): Promise<Admin> {
  const a = await currentAdmin();
  if (!a) redirect('/admin/login');
  return a;
}
/** For API routes: returns admin or null (caller responds 401). */
export const requireAdminApi = currentAdmin;

export function verifyLogin(email: string, password: string): Admin | null {
  const row = get<Admin & { password_hash: string }>('SELECT * FROM admins WHERE email = ?', email.trim().toLowerCase());
  // always run a compare to keep timing similar
  const ok = bcrypt.compareSync(password, row?.password_hash ?? '$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalid.');
  return row && ok ? { id: row.id, email: row.email, is_default: row.is_default } : null;
}

// Tiny in-memory rate limiter (per process).
const hits = new Map<string, number[]>();
export function rateLimit(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const arr = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (arr.length >= max) { hits.set(key, arr); return false; }
  arr.push(now); hits.set(key, arr);
  return true;
}
export function clientIp(req: Request): string {
  return req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
}
