import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { VERIFIED_V2V, estimateCost, type CatalogModel } from '@/lib/engine/models';

export interface ModelOption {
  id: string; name: string; resolutions: string[] | null; durations: string | null;
  /** Estimated USD per second of output video, per resolution (video-to-video input pricing). */
  perSecond: Record<string, { low: number; high: number }>;
}

const SELECTABLE = ['480p', '720p', '1080p'];

function toOption(m: CatalogModel): ModelOption {
  const d = (m.supported_durations ?? []).filter((x) => x > 0).sort((a, b) => a - b);
  const resolutions = (m.supported_resolutions ?? SELECTABLE).filter((r) => SELECTABLE.includes(r));
  const perSecond: ModelOption['perSecond'] = {};
  for (const r of resolutions) {
    const e = estimateCost(m, { resolution: r, duration: 1, aspect: '16:9' });
    if (e) perSecond[r] = { low: e.low, high: e.high };
  }
  return { id: m.id, name: m.name || m.id, resolutions, durations: d.length ? `${d[0]}–${d[d.length - 1]}s` : null, perSecond };
}

const fallback = (): ModelOption[] => [...VERIFIED_V2V].map((id) => ({ id, name: id, resolutions: null, durations: null, perSecond: {} }));

/** Supported video-to-video models with pricing. The OpenRouter model catalog is public, so no API key is needed. */
export async function GET() {
  if (!(await requireAdminApi())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const res = await fetch('https://openrouter.ai/api/v1/videos/models', { signal: AbortSignal.timeout(8000), cache: 'no-store' });
    if (!res.ok) throw new Error(String(res.status));
    const catalog: CatalogModel[] = ((await res.json()) as { data?: CatalogModel[] }).data ?? [];
    const models = catalog.filter((m) => VERIFIED_V2V.has(m.id)).map(toOption)
      .sort((a, b) => (a.perSecond['720p']?.low ?? 9) - (b.perSecond['720p']?.low ?? 9));
    return NextResponse.json({ models: models.length ? models : fallback(), live: models.length > 0 });
  } catch {
    return NextResponse.json({ models: fallback(), live: false });
  }
}
