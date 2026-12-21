import { NextResponse, after } from 'next/server';
import { get, run, nowIso } from '@/lib/db';
import { loadSettings } from '@/lib/settings';
import { isBlobUrl, newId } from '@/lib/files';
import { advance } from '@/lib/worker';
import { clientIp, rateLimit } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** The video has already been uploaded to Blob by the browser; this creates the request and starts the job. */
export async function POST(req: Request) {
  const ip = clientIp(req);
  const settings = await loadSettings();
  if (!settings.acceptingRequests) return fail('We are not accepting new requests right now. Please check back soon.', 503);
  if (!(await rateLimit(`submit:${ip}`, 5, 60 * 60_000))) return fail('Too many requests. Please try again later.', 429);

  const b = await req.json().catch(() => null) as Record<string, unknown> | null;
  if (!b) return fail('Invalid request.');

  const name = String(b.name ?? '').trim().slice(0, 100);
  const phone = String(b.phone ?? '').trim();
  const note = String(b.note ?? '').trim().slice(0, 500);
  const furnitureId = Number(b.furnitureId);
  const duration = Number(b.duration);
  const width = Math.round(Number(b.width));
  const height = Math.round(Number(b.height));
  const roomLength = Number(b.roomLength);
  const roomWidth = Number(b.roomWidth);
  const roomUnit = b.roomUnit === 'm' ? 'm' : 'ft';

  if (name.length < 2) return fail('Please enter your name.');
  if (!/^\+?[0-9 ()-]{7,20}$/.test(phone) || phone.replace(/\D/g, '').length < 7) return fail('Please enter a valid phone number.');
  if (!(roomLength > 0 && roomLength <= 1000) || !(roomWidth > 0 && roomWidth <= 1000)) return fail('Please enter your room length and width.');
  const furniture = await get<{ id: number; name: string }>('SELECT id, name FROM furniture WHERE id = ? AND active = 1', furnitureId);
  if (!furniture) return fail('Please select a furniture item.');
  if (!isBlobUrl(b.videoUrl)) return fail('Please upload a room video.');
  if (!(duration > 0)) return fail('Could not read the video length. Please try another file.');
  if (duration > settings.maxVideoSeconds + 0.5) return fail(`Please upload a video of ${settings.maxVideoSeconds} seconds or less.`);

  if (width > 0 && height > 0 && width * height < 407_696)
    return fail(`Your video is only ${width}×${height} pixels, which is too small. Please record at 720p or higher and try again.`);

  const id = newId();
  await run(`INSERT INTO requests (id, user_name, phone, furniture_id, furniture_name, note, input_url, input_duration, input_width, input_height, ip, created_at, room_length, room_width, room_unit)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id, name, phone, furniture.id, furniture.name, note, b.videoUrl, duration,
    width > 0 && width < 20000 ? width : null, height > 0 && height < 20000 ? height : null, ip, nowIso(),
    Math.round(roomLength * 100) / 100, Math.round(roomWidth * 100) / 100, roomUnit);
  after(() => advance(id));
  return NextResponse.json({ id });
}
