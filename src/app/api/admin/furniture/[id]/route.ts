import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { all, get, run } from '@/lib/db';
import { isBlobUrl, removeUrls } from '@/lib/files';

const MAX_IMAGES = 6;
type Ctx = { params: Promise<{ id: string }> };
const unauthorized = () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
const bad = (error: string) => NextResponse.json({ error }, { status: 400 });

interface ImageIn { url: string; cutoutUrl?: string | null }

export async function PATCH(req: Request, { params }: Ctx) {
  if (!(await requireAdminApi())) return unauthorized();
  const id = Number((await params).id);
  if (!(await get('SELECT id FROM furniture WHERE id = ?', id))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const b = await req.json().catch(() => null) as { name?: string; description?: string; prompt?: string; active?: boolean; addImages?: ImageIn[]; removeImageIds?: number[] } | null;
  if (!b) return bad('Invalid request.');
  const name = String(b.name ?? '').trim();
  if (!name) return bad('Name is required.');

  const existing = await all<{ id: number; url: string; cutout_url: string | null }>(
    'SELECT id, url, cutout_url FROM furniture_images WHERE furniture_id = ? ORDER BY position, id', id);
  const removeIds = new Set((b.removeImageIds ?? []).map(Number));
  const keep = existing.filter((e) => !removeIds.has(e.id));
  const added = (b.addImages ?? []).filter((i) => isBlobUrl(i?.url));
  if (keep.length + added.length === 0) return bad('An item needs at least one image.');
  if (keep.length + added.length > MAX_IMAGES) {
    await removeUrls(added.flatMap((i) => [i.url, i.cutoutUrl]));
    return bad(`At most ${MAX_IMAGES} images per item.`);
  }

  for (const e of existing.filter((x) => removeIds.has(x.id))) {
    await run('DELETE FROM furniture_images WHERE id = ?', e.id);
    await removeUrls([e.url, e.cutout_url]);
  }
  for (const [i, img] of added.entries())
    await run('INSERT INTO furniture_images (furniture_id, url, cutout_url, position) VALUES (?,?,?,?)',
      id, img.url, isBlobUrl(img.cutoutUrl) ? img.cutoutUrl : null, keep.length + i);
  await run('UPDATE furniture SET name=?, description=?, prompt=?, active=? WHERE id=?',
    name, String(b.description ?? '').trim(), String(b.prompt ?? '').trim(), b.active === false ? 0 : 1, id);
  return NextResponse.json({ ok: true });
}

export async function DELETE(_: Request, { params }: Ctx) {
  if (!(await requireAdminApi())) return unauthorized();
  const id = Number((await params).id);
  if (!(await get('SELECT id FROM furniture WHERE id = ?', id))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const imgs = await all<{ url: string; cutout_url: string | null }>('SELECT url, cutout_url FROM furniture_images WHERE furniture_id = ?', id);
  // Past requests keep their furniture_name; furniture_id is only used for new work.
  await run('DELETE FROM furniture WHERE id = ?', id);
  await removeUrls(imgs.flatMap((i) => [i.url, i.cutout_url]));
  return NextResponse.json({ ok: true });
}
