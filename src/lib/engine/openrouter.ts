import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { PipelineError, fromHttpStatus, redact } from './errors';
import type { CatalogModel } from './models';

export type JobStatus = 'pending' | 'in_progress' | 'completed' | 'failed' | 'cancelled' | 'expired';
export interface VideoJob {
  id: string; polling_url?: string; status: JobStatus; error?: string; generation_id?: string;
  expires_at?: number; unsigned_urls?: string[]; urls?: string[]; usage?: { cost?: number | null; is_byok?: boolean };
}

export interface VideoRequestInput {
  model: string; prompt: string; duration: number; resolution: string; aspectRatio?: string;
  videoUrl: string; imageUrls: string[]; generateAudio: boolean;
}

/**
 * Builds the documented POST /videos body. Source video + furniture image go in input_references.
 * NEVER add frame_images: OpenRouter then treats the request as image-to-video.
 */
export function buildVideoRequest(i: VideoRequestInput): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: i.model, prompt: i.prompt, duration: i.duration, resolution: i.resolution,
    generate_audio: i.generateAudio,
    input_references: [
      { type: 'video_url', video_url: { url: i.videoUrl } },
      ...i.imageUrls.map((url) => ({ type: 'image_url', image_url: { url } })),
    ],
  };
  if (i.aspectRatio) body.aspect_ratio = i.aspectRatio;
  return body;
}

/** Log-safe copy: inline base64 payloads replaced with their size. */
export function redactBody(body: any): any {
  return JSON.parse(JSON.stringify(body, (_k, v) =>
    typeof v === 'string' && v.startsWith('data:') ? `${v.slice(0, v.indexOf(',') + 1)}<${v.length} chars>` : v));
}

export interface ClientOptions {
  apiKey: string; baseUrl?: string; fetchImpl?: typeof fetch; sleep?: (ms: number) => Promise<void>; maxRetries?: number; retryBaseMs?: number;
}

export class OpenRouterClient {
  private base: string; private f: typeof fetch; private sleep: (ms: number) => Promise<void>;
  private maxRetries: number; private retryBase: number;
  constructor(private o: ClientOptions) {
    this.base = o.baseUrl ?? 'https://openrouter.ai/api/v1';
    this.f = o.fetchImpl ?? fetch;
    this.sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.maxRetries = o.maxRetries ?? 4;
    this.retryBase = o.retryBaseMs ?? 2000;
  }

  private async req(path: string, init: RequestInit & { retryOn?: (s: number) => boolean } = {}): Promise<Response> {
    const retryOn = init.retryOn ?? ((s) => s === 429 || s >= 500);
    let lastErr: PipelineError | undefined;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      let res: Response;
      try {
        res = await this.f(path.startsWith('http') ? path : this.base + path, {
          ...init, headers: { Authorization: `Bearer ${this.o.apiKey}`, 'Content-Type': 'application/json', ...(init.headers as any) },
        });
      } catch (e: any) {
        lastErr = new PipelineError('NETWORK', `Network error: ${redact(String(e?.message ?? e), this.o.apiKey)}`, 'Check your connection and retry.');
        if (init.method === 'POST') throw lastErr; // request may have reached the server; don't risk a duplicate charge
        if (attempt === this.maxRetries) throw lastErr;
        await this.sleep(this.retryBase * 2 ** attempt);
        continue;
      }
      if (res.ok) return res;
      const text = await res.text().catch(() => '');
      lastErr = fromHttpStatus(res.status, text, this.o.apiKey);
      if (!retryOn(res.status) || attempt === this.maxRetries) throw lastErr;
      const ra = Number(res.headers.get('retry-after'));
      await this.sleep(Number.isFinite(ra) && ra > 0 ? ra * 1000 : this.retryBase * 2 ** attempt);
    }
    throw lastErr!;
  }

  async listVideoModels(): Promise<CatalogModel[]> {
    const res = await this.req('/videos/models');
    const json: any = await res.json();
    return json.data ?? [];
  }

  /** POST is retried only on 429 (rejected before admission). 5xx are NOT retried to avoid double charges. */
  async submit(body: Record<string, unknown>): Promise<VideoJob> {
    const res = await this.req('/videos', { method: 'POST', body: JSON.stringify(body), retryOn: (s) => s === 429 });
    const job = (await res.json()) as VideoJob;
    if (!job?.id) throw new PipelineError('PROVIDER_UNAVAILABLE', 'OpenRouter accepted the request but returned no job id.');
    return job;
  }

  async getJob(id: string): Promise<VideoJob> {
    return (await (await this.req(`/videos/${encodeURIComponent(id)}`)).json()) as VideoJob;
  }

  /** Download output. Order: authenticated content endpoint, then signed URLs (no key sent). */
  async download(job: VideoJob, dest: string): Promise<{ bytes: number; source: string }> {
    const candidates: { url: string; auth: boolean; label: string }[] = [
      { url: `${this.base}/videos/${encodeURIComponent(job.id)}/content?index=0`, auth: true, label: 'content endpoint' },
      ...(job.urls ?? []).slice(0, 1).map((u) => ({ url: u, auth: false, label: 'signed url' })),
    ];
    const errors: string[] = [];
    let gone = false;
    for (const c of candidates) {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const res = await this.f(c.url, { headers: c.auth ? { Authorization: `Bearer ${this.o.apiKey}` } : {} });
          if (!res.ok || !res.body) {
            if (res.status === 404 || res.status === 410) gone = true;
            errors.push(`${c.label}: HTTP ${res.status}`);
            if (res.status < 500 && res.status !== 429) break;
            await this.sleep(this.retryBase * 2 ** attempt);
            continue;
          }
          const part = dest + '.part';
          await pipeline(Readable.fromWeb(res.body as any), fs.createWriteStream(part));
          const { size } = await fsp.stat(part);
          if (size === 0) { await fsp.rm(part); errors.push(`${c.label}: empty body`); break; }
          await fsp.rename(part, dest);
          return { bytes: size, source: c.label };
        } catch (e: any) {
          errors.push(`${c.label}: ${redact(String(e?.message ?? e), this.o.apiKey)}`);
          await this.sleep(this.retryBase * 2 ** attempt);
        }
      }
    }
    if (gone && !(job.urls?.length))
      throw new PipelineError('OUTPUT_URL_MISSING', 'The generated video is missing or has expired on OpenRouter.', `Outputs are only retained for a limited time${job.expires_at ? ` (expired ${new Date(job.expires_at * 1000).toISOString()})` : ''}. Re-run generation.`);
    throw new PipelineError('DOWNLOAD_FAILED', `Could not download the output: ${errors.join('; ')}`, `Job ${job.id} is complete; re-run with --resume ${job.id} to retry the download without paying again.`);
  }
}
