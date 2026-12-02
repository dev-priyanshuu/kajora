import { NextResponse } from 'next/server';
import { advanceActive } from '@/lib/worker';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/** Backstop: advances any request still running (e.g. the customer closed the page). Vercel Cron sends the CRON_SECRET bearer token. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  await advanceActive(20);
  return NextResponse.json({ ok: true });
}
