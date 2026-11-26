import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { encrypt, loadSettings, maskKey, setSetting } from '@/lib/settings';
import { VERIFIED_V2V } from '@/lib/engine/models';

const unauthorized = () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

export async function GET() {
  if (!(await requireAdminApi())) return unauthorized();
  const { apiKey, ...s } = loadSettings();
  return NextResponse.json({ ...s, apiKeyMasked: maskKey(apiKey), hasApiKey: !!apiKey });
}

export async function PUT(req: Request) {
  if (!(await requireAdminApi())) return unauthorized();
  const b = await req.json().catch(() => ({}));
  if (typeof b.apiKey === 'string' && b.apiKey.trim()) {
    const k = b.apiKey.trim();
    if (!/^sk-or-/.test(k)) return NextResponse.json({ error: 'That does not look like an OpenRouter key (it should start with sk-or-).' }, { status: 400 });
    setSetting('openrouter_api_key', encrypt(k));
  }
  if (typeof b.publicBaseUrl === 'string') {
    const u = b.publicBaseUrl.trim().replace(/\/$/, '');
    if (u && !/^https:\/\/[^\s]+$/i.test(u)) return NextResponse.json({ error: 'Public base URL must start with https://' }, { status: 400 });
    setSetting('public_base_url', u);
  }
  if (typeof b.model === 'string' && b.model.trim()) {
    if (!VERIFIED_V2V.has(b.model.trim())) return NextResponse.json({ error: 'That model is not a supported video-to-video model.' }, { status: 400 });
    setSetting('model', b.model.trim());
  }
  if (typeof b.resolution === 'string' && ['480p', '720p', '1080p'].includes(b.resolution)) setSetting('resolution', b.resolution);
  if (typeof b.generateAudio === 'boolean') setSetting('generate_audio', String(b.generateAudio));
  if (typeof b.removeBackground === 'boolean') setSetting('remove_bg', String(b.removeBackground));
  if (typeof b.acceptingRequests === 'boolean') setSetting('accepting_requests', String(b.acceptingRequests));
  return NextResponse.json({ ok: true });
}

export async function DELETE() {
  if (!(await requireAdminApi())) return unauthorized();
  setSetting('openrouter_api_key', '');
  return NextResponse.json({ ok: true });
}
