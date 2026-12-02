import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { get, run, nowIso } from '@/lib/db';
import { isBlobUrl, removeUrls } from '@/lib/files';

const MAX_IMAGES = 6;

interface ImageIn { url: string; cutoutUrl?: string | null }

/** Photos are uploaded to Blob by the browser first; this receives their URLs. */
export async function POST(req: Request) {
  if (!(await requireAdminApi())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await req.json().catch(() => null) as { name?: string; description?: string; prompt?: string; active?: boolean; images?: ImageIn[] } | null;
  if (!b) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  const name = String(b.name ?? '').trim();
  const images = (b.images ?? []).filter((i) => isBlobUrl(i?.url));
  if (!name) return NextResponse.json({ error: 'Name is required.' }, { status: 400 });
  if (images.length === 0) return NextResponse.json({ error: 'Add at least one image.' }, { status: 400 });
  if (images.length > MAX_IMAGES) {
    await removeUrls(images.flatMap((i) => [i.url, i.cutoutUrl]));
    return NextResponse.json({ error: `At most ${MAX_IMAGES} images per item.` }, { status: 400 });
  }
  const row = await get<{ id: number }>(
    'INSERT INTO furniture (name, description, prompt, active, created_at) VALUES (?,?,?,?,?) RETURNING id',
    name, String(b.description ?? '').trim(), String(b.prompt ?? '').trim(), b.active === false ? 0 : 1, nowIso());
  for (const [i, img] of images.entries())
    await run('INSERT INTO furniture_images (furniture_id, url, cutout_url, position) VALUES (?,?,?,?)',
      row!.id, img.url, isBlobUrl(img.cutoutUrl) ? img.cutoutUrl : null, i);
  return NextResponse.json({ ok: true });
}
