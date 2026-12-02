import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { get, run } from '@/lib/db';
import { removeUrls } from '@/lib/files';
import { advance, retryRequest } from '@/lib/worker';

export const maxDuration = 300;
type Ctx = { params: Promise<{ id: string }> };
const unauthorized = () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

/** POST = retry a failed request (resumes by provider job id if one exists, so no double charge). */
export async function POST(_: Request, { params }: Ctx) {
  if (!(await requireAdminApi())) return unauthorized();
  const { id } = await params;
  const r = await get<{ status: string }>('SELECT status FROM requests WHERE id = ?', id);
  if (!r) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (r.status !== 'failed') return NextResponse.json({ error: 'Only failed requests can be retried.' }, { status: 400 });
  await retryRequest(id);
  await advance(id).catch(() => {});
  return NextResponse.json({ ok: true });
}

export async function DELETE(_: Request, { params }: Ctx) {
  if (!(await requireAdminApi())) return unauthorized();
  const { id } = await params;
  const r = await get<{ status: string; input_url: string; output_url: string | null }>('SELECT status, input_url, output_url FROM requests WHERE id = ?', id);
  if (!r) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (r.status === 'processing') return NextResponse.json({ error: 'Wait until processing finishes.' }, { status: 400 });
  await run('DELETE FROM requests WHERE id = ?', id);
  await removeUrls([r.input_url, r.output_url]);
  return NextResponse.json({ ok: true });
}
