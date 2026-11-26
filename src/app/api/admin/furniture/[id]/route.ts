import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { all, get, run } from '@/lib/db';
import { removeFile, saveFurnitureImage } from '@/lib/files';
import { ensureCutouts } from '@/lib/cutout';

const MAX_IMAGES = 6;
type Ctx = { params: Promise<{ id: string }> };
const unauthorized = () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
const bad = (error: string) => NextResponse.json({ error }, { status: 400 });

export async function PATCH(req: Request, { params }: Ctx) {
  if (!(await requireAdminApi())) return unauthorized();
  const id = Number((await params).id);
  if (!get('SELECT id FROM furniture WHERE id = ?', id)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const form = await req.formData().catch(() => null);
  if (!form) return bad('Invalid form data.');
  const name = String(form.get('name') ?? '').trim();
  if (!name) return bad('Name is required.');

  const existing = all<{ id: number; file: string; cutout_file: string | null }>('SELECT id, file, cutout_file FROM furniture_images WHERE furniture_id = ? ORDER BY position, id', id);
  const removeIds = new Set(form.getAll('removeImage').map((x) => Number(x)));
  const keep = existing.filter((e) => !removeIds.has(e.id));
  const added = form.getAll('images').filter((f): f is File => f instanceof File && f.size > 0);
  if (keep.length + added.length === 0) return bad('An item needs at least one image.');
  if (keep.length + added.length > MAX_IMAGES) return bad(`At most ${MAX_IMAGES} images per item.`);

  const saved: string[] = [];
  try {
    for (const f of added) saved.push(await saveFurnitureImage(f));
  } catch (e: any) {
    for (const f of saved) await removeFile('furniture', f);
    return bad(e.message);
  }
  for (const e of existing.filter((x) => removeIds.has(x.id))) {
    run('DELETE FROM furniture_images WHERE id = ?', e.id);
    await removeFile('furniture', e.file);
    await removeFile('furniture', e.cutout_file);
  }
  const base = keep.length;
  saved.forEach((f, i) => run('INSERT INTO furniture_images (furniture_id, file, position) VALUES (?,?,?)', id, f, base + i));
  const cover = all<{ file: string }>('SELECT file FROM furniture_images WHERE furniture_id = ? ORDER BY position, id LIMIT 1', id)[0]!.file;
  run('UPDATE furniture SET name=?, description=?, prompt=?, active=?, image_file=? WHERE id=?',
    name, String(form.get('description') ?? '').trim(), String(form.get('prompt') ?? '').trim(), form.get('active') === 'false' ? 0 : 1, cover, id);
  void ensureCutouts(id).catch(() => {});
  return NextResponse.json({ ok: true });
}

export async function DELETE(_: Request, { params }: Ctx) {
  if (!(await requireAdminApi())) return unauthorized();
  const id = Number((await params).id);
  const cur = get<{ image_file: string }>('SELECT image_file FROM furniture WHERE id = ?', id);
  if (!cur) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const files = all<{ file: string; cutout_file: string | null }>('SELECT file, cutout_file FROM furniture_images WHERE furniture_id = ?', id).flatMap((f) => [f.file, f.cutout_file ?? '']).filter(Boolean);
  // Past requests keep their furniture_name; furniture_id is only used for new work.
  run('DELETE FROM furniture WHERE id = ?', id);
  for (const f of new Set([...files, cur.image_file])) await removeFile('furniture', f);
  return NextResponse.json({ ok: true });
}
