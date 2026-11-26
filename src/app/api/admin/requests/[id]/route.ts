import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { get, run } from '@/lib/db';
import { removeFile } from '@/lib/files';
import { retryRequest } from '@/lib/worker';

type Ctx = { params: Promise<{ id: string }> };
const unauthorized = () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

/** POST = retry a failed request (resumes by provider job id if one exists, so no double charge). */
export async function POST(_: Request, { params }: Ctx) {
  if (!(await requireAdminApi())) return unauthorized();
  const { id } = await params;
  const r = get<{ status: string }>('SELECT status FROM requests WHERE id = ?', id);
  if (!r) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (r.status !== 'failed') return NextResponse.json({ error: 'Only failed requests can be retried.' }, { status: 400 });
  retryRequest(id);
  return NextResponse.json({ ok: true });
}

export async function DELETE(_: Request, { params }: Ctx) {
  if (!(await requireAdminApi())) return unauthorized();
  const { id } = await params;
  const r = get<{ status: string; input_file: string; output_file: string | null }>('SELECT status, input_file, output_file FROM requests WHERE id = ?', id);
  if (!r) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (r.status === 'processing') return NextResponse.json({ error: 'Wait until processing finishes.' }, { status: 400 });
  run('DELETE FROM requests WHERE id = ?', id);
  await removeFile('inputs', r.input_file);
  await removeFile('outputs', r.output_file);
  return NextResponse.json({ ok: true });
}
