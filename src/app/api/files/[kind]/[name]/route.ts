import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { Readable } from 'node:stream';
import { SAFE_NAME, filePath, type FileKind } from '@/lib/files';

export const dynamic = 'force-dynamic';

const TYPES: Record<string, string> = {
  mp4: 'video/mp4', mov: 'video/quicktime', m4v: 'video/mp4', webm: 'video/webm',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
};

/**
 * Serves uploaded/generated files with HTTP Range support (needed for video seeking and for the provider to fetch the room video).
 * File names are random UUIDs, so they act as unguessable links.
 */
export async function GET(req: Request, { params }: { params: Promise<{ kind: string; name: string }> }) {
  const { kind, name } = await params;
  if (!['inputs', 'outputs', 'furniture'].includes(kind) || !SAFE_NAME.test(name) || name.includes('..'))
    return new Response('Not found', { status: 404 });
  const p = filePath(kind as FileKind, name);
  const stat = await fsp.stat(p).catch(() => null);
  if (!stat?.isFile()) return new Response('Not found', { status: 404 });

  const type = TYPES[name.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream';
  const headers: Record<string, string> = {
    'Content-Type': type, 'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff',
    'Cache-Control': kind === 'furniture' ? 'public, max-age=3600' : 'private, max-age=300',
  };
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') ?? '');
  if (range) {
    let start = range[1] ? Number(range[1]) : NaN;
    let end = range[2] ? Number(range[2]) : NaN;
    if (Number.isNaN(start)) { start = Math.max(0, stat.size - end); end = stat.size - 1; }
    else if (Number.isNaN(end) || end >= stat.size) end = stat.size - 1;
    if (start > end || start >= stat.size)
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${stat.size}` } });
    return new Response(Readable.toWeb(fs.createReadStream(p, { start, end })) as ReadableStream, {
      status: 206, headers: { ...headers, 'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Content-Length': String(end - start + 1) },
    });
  }
  return new Response(Readable.toWeb(fs.createReadStream(p)) as ReadableStream, { headers: { ...headers, 'Content-Length': String(stat.size) } });
}
