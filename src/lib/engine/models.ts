import { PipelineError } from './errors';

export interface CatalogModel {
  id: string; name?: string; description?: string;
  supported_resolutions?: string[] | null; supported_aspect_ratios?: string[] | null;
  supported_sizes?: string[] | null; supported_durations?: number[] | null;
  generate_audio?: boolean; pricing_skus?: Record<string, string> | null;
  allowed_passthrough_parameters?: string[] | null;
}

/** Verified in docs/RESEARCH.md: video + reference image + text edit are documented together (BytePlus) and OpenRouter honours video refs for Seedance gen 2+. */
export const VERIFIED_V2V = new Set([
  'bytedance/seedance-2.0', 'bytedance/seedance-2.0-fast', 'bytedance/seedance-2.0-mini',
  'bytedance/seedance-2.5', 'bytedance/seedance-2.5-flash',
]);
/** Video editing is advertised, but source-video + product-image input via OpenRouter is not documented. */
export const UNVERIFIED_V2V = new Set([
  'runway/aleph-2', 'google/gemini-omni-1.2-flash', 'google/gemini-omni-1.1-flash',
  'black-forest-labs/flux-video-edit', 'alibaba/wan-2.7',
]);

export type Capability = 'verified' | 'unverified';

export function checkCapability(modelId: string, catalog: CatalogModel[], allowUnverified: boolean): { capability: Capability; model: CatalogModel } {
  const model = catalog.find((m) => m.id === modelId);
  if (!model) throw new PipelineError('MODEL_NOT_FOUND', `Model "${modelId}" is not in OpenRouter's video model catalog.`, 'Run: curl https://openrouter.ai/api/v1/videos/models  and pick a listed id.');
  if (VERIFIED_V2V.has(modelId)) return { capability: 'verified', model };
  if (UNVERIFIED_V2V.has(modelId)) {
    if (!allowUnverified)
      throw new PipelineError('MODEL_UNVERIFIED', `"${modelId}" advertises video editing, but OpenRouter does not document accepting both a source video AND a furniture reference image for it.`,
        'Use bytedance/seedance-2.0, or set ALLOW_UNVERIFIED_MODEL=true to try anyway (may be rejected, ignore the image, or incur charges).');
    return { capability: 'unverified', model };
  }
  throw new PipelineError('MODEL_NOT_V2V', `"${modelId}" is not a verified video-to-video model (it generates from text/image only). Not substituting image-to-video.`,
    'Use bytedance/seedance-2.0. See docs/RESEARCH.md for the comparison.');
}

/** Choose an integer output duration the model supports, closest to the wanted value. */
export function chooseDuration(wanted: number, supported: number[] | null | undefined): { duration: number; note?: string } {
  const w = Math.max(1, Math.round(wanted));
  if (!supported || supported.length === 0) return { duration: w };
  const sorted = [...supported].filter((d) => d > 0).sort((a, b) => a - b);
  if (sorted.includes(w)) return { duration: w };
  const nearest = sorted.reduce((best, d) => (Math.abs(d - w) < Math.abs(best - w) ? d : best));
  return { duration: nearest, note: `Requested ${w}s is not supported by this model (${sorted[0]}–${sorted[sorted.length - 1]}s); using ${nearest}s.` };
}

export function validateResolution(res: string, model: CatalogModel): void {
  const ok = model.supported_resolutions;
  if (ok && ok.length && !ok.includes(res))
    throw new PipelineError('CONFIG_INVALID', `VIDEO_RESOLUTION "${res}" is not supported by ${model.id}. Supported: ${ok.join(', ')}.`);
}

/** Pixel size of the output for resolution + aspect ratio, from the catalog's supported_sizes. */
export function outputSize(model: CatalogModel, resolution: string, aspect: string | undefined): { w: number; h: number } | undefined {
  const tier = parseInt(resolution, 10);
  if (!aspect || !Number.isFinite(tier)) return undefined;
  const [a, b] = aspect.split(':').map(Number);
  if (!a || !b) return undefined;
  for (const s of model.supported_sizes ?? []) {
    const [w, h] = s.split('x').map(Number);
    if (w && h && Math.min(w, h) === tier && Math.abs(w / h - a / b) < 0.02) return { w, h };
  }
  return undefined;
}

export interface CostEstimate { low: number; high: number; basis: string }

/** ESTIMATE from catalog pricing_skus. Never presented as an actual charge. */
export function estimateCost(model: CatalogModel, p: { resolution: string; duration: number; aspect?: string }): CostEstimate | undefined {
  const skus = model.pricing_skus ?? {};
  const num = (k: string) => (skus[k] !== undefined ? Number(skus[k]) : undefined);
  const suffix = /1080/.test(p.resolution) ? '_1080p' : /4k/i.test(p.resolution) ? '_4k' : '';
  const size = outputSize(model, p.resolution, p.aspect);
  const withVideo = num(`video_tokens${suffix}_with_video_input`);
  const plain = num(`video_tokens${suffix}`);
  if ((withVideo !== undefined || plain !== undefined) && size) {
    const tokens = (size.w * size.h * p.duration * 24) / 1024;
    const prices = [withVideo, plain].filter((x): x is number => x !== undefined);
    return { low: Math.min(...prices) * tokens, high: Math.max(...prices) * tokens,
      basis: `${Math.round(tokens).toLocaleString('en-US')} tokens ((H×W×duration×24)/1024) × catalog token price` };
  }
  const cents = num('cents_per_second_output');
  if (cents !== undefined) {
    const v = Math.max(cents * p.duration, num('minimum_cents_per_generation') ?? 0) / 100;
    return { low: v, high: v, basis: `${cents}¢/s × ${p.duration}s (min applied)` };
  }
  const perSec = num('duration_seconds') ?? num(`duration_seconds_with_audio${suffix === '' ? '_' + p.resolution : suffix}`);
  if (perSec !== undefined) return { low: perSec * p.duration, high: perSec * p.duration, basis: `$${perSec}/s × ${p.duration}s` };
  return undefined;
}
