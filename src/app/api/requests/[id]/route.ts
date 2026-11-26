import { NextResponse } from 'next/server';
import { get } from '@/lib/db';
import { fileUrl } from '@/lib/files';

export const dynamic = 'force-dynamic';

/** Public status endpoint. The id is an unguessable UUID; no cost or internal data is exposed. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = get<any>('SELECT status, stage, error, output_file FROM requests WHERE id = ?', id);
  if (!r) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json({
    status: r.status, stage: r.stage,
    error: r.status === 'failed' ? 'We could not process this video. Please try again with a different clip, or contact us.' : null,
    outputUrl: r.status === 'done' ? fileUrl('outputs', r.output_file) : null,
  });
}
