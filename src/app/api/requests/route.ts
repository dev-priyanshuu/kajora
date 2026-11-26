import { NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { get, run } from '@/lib/db';
import { loadSettings } from '@/lib/settings';
import { saveUpload, removeFile } from '@/lib/files';
import { enqueue } from '@/lib/worker';
import { clientIp, rateLimit } from '@/lib/auth';

export const dynamic = 'force-dynamic';
const MAX_UPLOAD = 100 * 1024 * 1024;
const VIDEO_EXT = ['mp4', 'mov', 'm4v', 'webm'];

const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function POST(req: Request) {
  const ip = clientIp(req);
  if (!rateLimit(`submit:${ip}`, 5, 60 * 60_000)) return fail('Too many requests. Please try again later.', 429);
  if (!loadSettings().acceptingRequests) return fail('We are not accepting new requests right now. Please check back soon.', 503);

  let form: FormData;
  try { form = await req.formData(); } catch { return fail('Invalid form data.'); }

  const name = String(form.get('name') ?? '').trim().slice(0, 100);
  const phone = String(form.get('phone') ?? '').trim();
  const note = String(form.get('note') ?? '').trim().slice(0, 500);
  const furnitureId = Number(form.get('furnitureId'));
  const video = form.get('video');

  if (name.length < 2) return fail('Please enter your name.');
  if (!/^\+?[0-9 ()-]{7,20}$/.test(phone) || phone.replace(/\D/g, '').length < 7) return fail('Please enter a valid phone number.');
  const furniture = get<{ id: number; name: string }>('SELECT id, name FROM furniture WHERE id = ? AND active = 1', furnitureId);
  if (!furniture) return fail('Please select a furniture item.');
  if (!(video instanceof File) || video.size === 0) return fail('Please upload a room video.');
  if (video.size > MAX_UPLOAD) return fail('Video is too large (max 100 MB).');
  const ext = video.name.split('.').pop()?.toLowerCase() ?? '';
  if (!VIDEO_EXT.includes(ext) && !video.type.startsWith('video/')) return fail('Please upload a video file (mp4, mov or webm).');

  const inputFile = await saveUpload('inputs', video, VIDEO_EXT.includes(ext) ? ext : 'mp4').catch(() => null);
  if (!inputFile) return fail('Could not save your video. Please try again.', 500);

  const id = crypto.randomUUID();
  try {
    run('INSERT INTO requests (id, user_name, phone, furniture_id, furniture_name, note, input_file, ip) VALUES (?,?,?,?,?,?,?,?)',
      id, name, phone, furniture.id, furniture.name, note, inputFile, ip);
  } catch {
    await removeFile('inputs', inputFile);
    return fail('Could not create your request.', 500);
  }
  enqueue(id);
  return NextResponse.json({ id });
}
