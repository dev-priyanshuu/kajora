import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { encrypt, loadSettings, maskKey, setSetting } from '@/lib/settings';
import { VERIFIED_V2V } from '@/lib/engine/models';

const unauthorized = () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

export async function GET() {
  if (!(await requireAdminApi())) return unauthorized();
  const { apiKey, ...s } = await loadSettings();
  return NextResponse.json({ ...s, apiKeyMasked: maskKey(apiKey), hasApiKey: !!apiKey });
}

export async function PUT(req: Request) {
  if (!(await requireAdminApi())) return unauthorized();
  const b = await req.json().catch(() => ({}));
  if (typeof b.apiKey === 'string' && b.apiKey.trim()) {
    const k = b.apiKey.trim();
    if (!/^sk-or-/.test(k)) return NextResponse.json({ error: 'That does not look like an OpenRouter key (it should start with sk-or-).' }, { status: 400 });
    await setSetting('openrouter_api_key', await encrypt(k));
  }
  if (typeof b.model === 'string' && b.model.trim()) {
    if (!VERIFIED_V2V.has(b.model.trim())) return NextResponse.json({ error: 'That model is not a supported video-to-video model.' }, { status: 400 });
    await setSetting('model', b.model.trim());
  }
  if (typeof b.resolution === 'string' && ['480p', '720p', '1080p'].includes(b.resolution)) await setSetting('resolution', b.resolution);
  if (typeof b.generateAudio === 'boolean') await setSetting('generate_audio', String(b.generateAudio));
  if (typeof b.acceptingRequests === 'boolean') await setSetting('accepting_requests', String(b.acceptingRequests));
  return NextResponse.json({ ok: true });
}

export async function DELETE() {
  if (!(await requireAdminApi())) return unauthorized();
  await setSetting('openrouter_api_key', '');
  return NextResponse.json({ ok: true });
}
