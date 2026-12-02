import { NextResponse } from 'next/server';
import { all } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  const rows = await all<{ id: number; name: string; description: string }>(
    'SELECT id, name, description FROM furniture WHERE active = 1 ORDER BY name');
  const imgs = await all<{ furniture_id: number; url: string }>('SELECT furniture_id, url FROM furniture_images ORDER BY position, id');
  return NextResponse.json(rows.map((r) => ({
    id: r.id, name: r.name, description: r.description,
    images: imgs.filter((i) => i.furniture_id === r.id).map((i) => i.url),
  })));
}
