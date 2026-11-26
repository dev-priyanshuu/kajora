import { NextResponse } from 'next/server';
import { all } from '@/lib/db';
import { fileUrl } from '@/lib/files';

export const dynamic = 'force-dynamic';

export function GET() {
  const rows = all<{ id: number; name: string; description: string; image_file: string }>(
    'SELECT id, name, description, image_file FROM furniture WHERE active = 1 ORDER BY name');
  return NextResponse.json(rows.map((r) => ({ id: r.id, name: r.name, description: r.description, imageUrl: fileUrl('furniture', r.image_file) })));
}
