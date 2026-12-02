import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { all, get, run, nowIso } from './db';
import { loadSettings, type AppSettings } from './settings';
import { saveBuffer } from './files';
import { PipelineError, redact } from './engine/errors';
import { OpenRouterClient, buildVideoRequest } from './engine/openrouter';
import { checkCapability, chooseDuration, estimateCost } from './engine/models';
import { sniffImage, toDataUrl } from './engine/imageProcessor';
import { generatePrompt } from './engine/generatePrompt';

/**
 * Serverless job runner. There is no long-lived process: each call to advance() does one short step
 * (submit the job, or check on it and finish it). It is driven by the user's status polling, the admin pages,
 * and a daily cron as a backstop. A DB lock stops two callers from advancing the same request at once.
 */

const LOCK_MS = 120_000;
const CHECK_EVERY_MS = 8_000;
const TIMEOUT_MS = 45 * 60_000;

interface RequestRow {
  id: string; furniture_id: number | null; furniture_name: string; note: string;
  input_url: string; input_duration: number | null; input_width: number | null; input_height: number | null;
  job_id: string | null; status: string; started_at: string | null; checked_at: string | null;
}

const setStage = (id: string, stage: string) => run('UPDATE requests SET stage = ? WHERE id = ?', stage, id);

function nearestAspectRatio(w: number, h: number, supported: string[]): string | undefined {
  const target = w / h;
  let best: string | undefined, bestErr = Infinity;
  for (const r of supported) {
    const [a, b] = r.split(':').map(Number);
    if (!a || !b) continue;
    const err = Math.abs(Math.log(a / b / target));
    if (err < bestErr) { bestErr = err; best = r; }
  }
  return best;
}

export async function advance(id: string): Promise<void> {
  const now = Date.now();
  const claimed = (await run(
    `UPDATE requests SET lock_until = ? WHERE id = ? AND status IN ('queued','processing') AND (lock_until IS NULL OR lock_until < ?) RETURNING *`,
    new Date(now + LOCK_MS).toISOString(), id, new Date(now).toISOString()))[0] as RequestRow | undefined;
  if (!claimed) return;

  const settings = await loadSettings();
  try {
    if (!settings.apiKey) throw new PipelineError('CONFIG_MISSING_KEY', 'The OpenRouter API key is not configured.', 'Admin: set it under Settings.');
    const client = new OpenRouterClient({ apiKey: settings.apiKey });
    if (!claimed.job_id) await submit(claimed, settings, client);
    else await check(claimed, client);
  } catch (e: any) {
    const key = settings.apiKey;
    const msg = redact(String(e?.message ?? e), key);
    const hint = e instanceof PipelineError && e.hint ? ` ${redact(e.hint, key)}` : '';
    // job_id (if any) is kept, so an admin retry resumes the paid job instead of paying again.
    await run("UPDATE requests SET status = 'failed', stage = 'Failed', error = ?, completed_at = ? WHERE id = ?", msg + hint, nowIso(), id);
  } finally {
    await run('UPDATE requests SET lock_until = NULL WHERE id = ?', id).catch(() => {});
  }
}

/** Advance every request that is still running. Used by admin pages and the cron backstop. */
export async function advanceActive(limit = 5): Promise<void> {
  const rows = await all<{ id: string }>("SELECT id FROM requests WHERE status IN ('queued','processing') ORDER BY created_at LIMIT ?", limit);
  await Promise.all(rows.map((r) => advance(r.id).catch(() => {})));
}

async function fetchDataUrl(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new PipelineError('INPUT_INVALID', `Could not load a furniture photo (HTTP ${res.status}).`);
  const buf = Buffer.from(await res.arrayBuffer());
  const mime = sniffImage(buf);
  if (!mime) throw new PipelineError('UNSUPPORTED_FORMAT', 'A furniture photo is not a PNG, JPEG or WebP file.');
  return toDataUrl(buf, mime);
}

async function submit(row: RequestRow, s: AppSettings, client: OpenRouterClient) {
  const id = row.id;
  await run("UPDATE requests SET status = 'processing', started_at = COALESCE(started_at, ?), error = NULL WHERE id = ?", nowIso(), id);

  await setStage(id, 'Checking the video model');
  const catalog = await client.listVideoModels();
  const { model } = checkCapability(s.model, catalog, false);

  const seconds = row.input_duration ?? 5;
  const maxDur = Math.max(...(model.supported_durations ?? [Infinity]));
  if (seconds > maxDur + 0.5)
    throw new PipelineError('INPUT_INVALID', `Your video is ${seconds.toFixed(1)}s but at most ${maxDur}s is supported.`, 'Please upload a shorter clip.');
  const dur = chooseDuration(seconds, model.supported_durations);
  const aspect = row.input_width && row.input_height
    ? nearestAspectRatio(row.input_width, row.input_height, model.supported_aspect_ratios ?? []) : undefined;
  const est = estimateCost(model, { resolution: s.resolution, duration: dur.duration, aspect });

  const furniture = row.furniture_id ? await get<{ id: number; name: string; prompt: string }>('SELECT id, name, prompt FROM furniture WHERE id = ?', row.furniture_id) : undefined;
  if (!furniture) throw new PipelineError('INPUT_INVALID', 'The selected furniture no longer exists.');
  await setStage(id, 'Preparing furniture photos');
  const photos = await all<{ url: string; cutout_url: string | null }>(
    'SELECT url, cutout_url FROM furniture_images WHERE furniture_id = ? ORDER BY position, id LIMIT 6', furniture.id);
  if (!photos.length) throw new PipelineError('INPUT_INVALID', 'The selected furniture has no photos.');
  // Prefer the background-removed photo so the model cannot copy the showroom scene into the room video.
  const imageUrls = await Promise.all(photos.map((p) => fetchDataUrl(p.cutout_url || p.url)));

  const base = furniture.prompt.trim() || `Place the ${furniture.name} naturally in the room at a sensible location, facing the camera.`;
  const instruction = row.note.trim() ? `${base} Customer note: ${row.note.trim()}` : base;
  const prompt = generatePrompt({ instruction, style: 'seedance', imageCount: imageUrls.length });

  await setStage(id, 'Submitting to the video model');
  const body = buildVideoRequest({
    model: model.id, prompt, duration: dur.duration, resolution: s.resolution, aspectRatio: aspect,
    videoUrl: row.input_url, imageUrls, generateAudio: s.generateAudio,
  });
  const job = await client.submit(body);
  await run('UPDATE requests SET job_id = ?, prompt = ?, model = ?, resolution = ?, duration = ?, est_low = ?, est_high = ?, stage = ? WHERE id = ?',
    job.id, prompt, model.id, s.resolution, dur.duration, est?.low ?? null, est?.high ?? null, 'Generating video (this can take a few minutes)', id);
}

async function check(row: RequestRow, client: OpenRouterClient) {
  const id = row.id;
  if (row.checked_at && Date.now() - Date.parse(row.checked_at) < CHECK_EVERY_MS) return;
  await run('UPDATE requests SET checked_at = ? WHERE id = ?', nowIso(), id);

  const job = await client.getJob(row.job_id!);
  if (job.status === 'completed') {
    await setStage(id, 'Downloading result');
    const tmp = path.join(os.tmpdir(), `${id}.mp4`);
    try {
      await client.download(job, tmp);
      const url = await saveBuffer(`outputs/${id}.mp4`, await fs.readFile(tmp), 'video/mp4');
      await run("UPDATE requests SET status = 'done', stage = 'Done', output_url = ?, cost = ?, completed_at = ? WHERE id = ?",
        url, job.usage?.cost ?? null, nowIso(), id);
    } finally {
      await fs.rm(tmp, { force: true }).catch(() => {});
    }
    return;
  }
  if (job.status === 'failed')
    throw new PipelineError('GENERATION_FAILED', `Generation failed: ${job.error ?? 'no reason given'}`,
      /face|moderat|safety|policy/i.test(job.error ?? '') ? 'The provider may have blocked the content (e.g. real human faces). Try a clip without people.' : undefined);
  if (job.status === 'cancelled' || job.status === 'expired') throw new PipelineError('GENERATION_FAILED', `The job ${job.status}.`);
  if (row.started_at && Date.now() - Date.parse(row.started_at) > TIMEOUT_MS)
    throw new PipelineError('TIMEOUT', `Timed out waiting for job ${row.job_id}.`, 'The job may still finish and be billed; an admin can retry it to resume without paying again.');
  await setStage(id, job.status === 'pending' ? 'Waiting for the video model' : 'Generating video (this can take a few minutes)');
}

/** Admin retry: resumes via the existing job id if there is one, otherwise resubmits. */
export async function retryRequest(id: string) {
  await run(`UPDATE requests SET status = CASE WHEN job_id IS NULL THEN 'queued' ELSE 'processing' END,
    stage = 'Waiting in queue', error = NULL, completed_at = NULL, lock_until = NULL, checked_at = NULL, started_at = ? WHERE id = ?`, nowIso(), id);
}
