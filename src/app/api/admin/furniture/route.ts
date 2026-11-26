import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { run } from '@/lib/db';
import { removeFile, saveFurnitureImage } from '@/lib/files';
import { ensureCutouts } from '@/lib/cutout';

const MAX_IMAGES = 6;

export async function POST(req: Request) {
  if (!(await requireAdminApi())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: 'Invalid form data.' }, { status: 400 });
  const name = String(form.get('name') ?? '').trim();
  const images = form.getAll('images').filter((f): f is File => f instanceof File && f.size > 0);
  if (!name) return NextResponse.json({ error: 'Name is required.' }, { status: 400 });
  if (images.length === 0) return NextResponse.json({ error: 'Add at least one image.' }, { status: 400 });
  if (images.length > MAX_IMAGES) return NextResponse.json({ error: `At most ${MAX_IMAGES} images per item.` }, { status: 400 });

  const saved: string[] = [];
  try {
    for (const img of images) saved.push(await saveFurnitureImage(img));
  } catch (e: any) {
    for (const f of saved) await removeFile('furniture', f);
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
  const r = run('INSERT INTO furniture (name, description, image_file, prompt, active) VALUES (?,?,?,?,?)',
    name, String(form.get('description') ?? '').trim(), saved[0]!, String(form.get('prompt') ?? '').trim(), form.get('active') === 'false' ? 0 : 1);
  const id = Number(r.lastInsertRowid);
  saved.forEach((f, i) => run('INSERT INTO furniture_images (furniture_id, file, position) VALUES (?,?,?)', id, f, i));
  void ensureCutouts(id).catch(() => {});
  return NextResponse.json({ ok: true });
}
