import { NextResponse } from 'next/server';
import { get } from '@/lib/db';
import { advance } from '@/lib/worker';
import { publicError } from '@/lib/publicError';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/** Public status endpoint. The id is an unguessable UUID; no cost or internal data is exposed. Polling also drives the job forward. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  await advance(id).catch(() => {});
  const r = await get<{ status: string; stage: string; output_url: string | null; error: string | null; room_length: number | null; room_width: number | null; room_unit: string | null }>(
    'SELECT status, stage, output_url, error, room_length, room_width, room_unit FROM requests WHERE id = ?', id);
  if (!r) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json({
    status: r.status, stage: r.stage,
    error: r.status === 'failed' ? publicError(r.error) : null,
    outputUrl: r.status === 'done' ? r.output_url : null,
    room: r.room_length != null && r.room_width != null ? { length: r.room_length, width: r.room_width, unit: r.room_unit === 'm' ? 'm' : 'ft' } : null,
  });
}
