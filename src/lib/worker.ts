import { all, get, run } from './db';
import { loadSettings } from './settings';
import { filePath, randomName } from './files';
import { PipelineError, redact } from './engine/errors';
import { OpenRouterClient, buildVideoRequest, type VideoJob } from './engine/openrouter';
import { checkCapability, chooseDuration, estimateCost } from './engine/models';
import { probeVideo, transcodeReasons, transcodeVideo, nearestAspectRatio } from './engine/videoProcessor';
import { inspectImage, toDataUrl } from './engine/imageProcessor';
import { generatePrompt } from './engine/generatePrompt';
import { ensureCutouts } from './cutout';

const MAX_CONCURRENT = 2;
const POLL_MS = 15_000;
const TIMEOUT_MS = 30 * 60_000;

interface RequestRow {
  id: string; furniture_id: number | null; furniture_name: string; note: string;
  input_file: string; job_id: string | null; status: string;
}
interface FurnitureRow { id: number; name: string; image_file: string; prompt: string }

const g = globalThis as unknown as { __wq?: { queue: string[]; running: Set<string>; booted: boolean } };
const state = () => (g.__wq ??= { queue: [], running: new Set(), booted: false });

const setStage = (id: string, stage: string) => run('UPDATE requests SET stage = ? WHERE id = ?', stage, id);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function enqueue(id: string) {
  const s = state();
  if (s.running.has(id) || s.queue.includes(id)) return;
  s.queue.push(id);
  pump();
}

function pump() {
  const s = state();
  while (s.running.size < MAX_CONCURRENT && s.queue.length) {
    const id = s.queue.shift()!;
    s.running.add(id);
    void processRequest(id).finally(() => { s.running.delete(id); pump(); });
  }
}

/** Called once at server start: picks up requests that were interrupted by a restart (resumes by OpenRouter job id, no new charge). */
export function bootWorker() {
  const s = state();
  if (s.booted) return;
  s.booted = true;
  for (const r of all<{ id: string }>("SELECT id FROM requests WHERE status IN ('queued','processing') ORDER BY created_at")) enqueue(r.id);
}

async function processRequest(id: string) {
  const row = get<RequestRow>('SELECT * FROM requests WHERE id = ?', id);
  if (!row) return;
  const settings = loadSettings();
  const key = settings.apiKey;
  try {
    run("UPDATE requests SET status = 'processing', started_at = COALESCE(started_at, datetime('now')), error = NULL WHERE id = ?", id);
    if (!key) throw new PipelineError('CONFIG_MISSING_KEY', 'The OpenRouter API key is not configured.', 'Admin: set it under Settings.');
    const client = new OpenRouterClient({ apiKey: key });

    let jobId = row.job_id;
    if (!jobId) jobId = await submit(row, settings, client);
    else setStage(id, 'Resuming generation');

    setStage(id, 'Generating video (this can take a few minutes)');
    const job = await waitForJob(client, jobId, id);

    setStage(id, 'Downloading result');
    const outName = randomName('mp4');
    await client.download(job, filePath('outputs', outName));
    run("UPDATE requests SET status = 'done', stage = 'Done', output_file = ?, cost = ?, completed_at = datetime('now') WHERE id = ?",
      outName, job.usage?.cost ?? null, id);
  } catch (e: any) {
    const msg = redact(String(e?.message ?? e), key);
    const hint = e instanceof PipelineError && e.hint ? ` ${redact(e.hint, key)}` : '';
    // A timeout leaves the paid job running upstream; keep job_id so an admin can retry (resume) without paying again.
    run("UPDATE requests SET status = 'failed', stage = 'Failed', error = ?, completed_at = datetime('now') WHERE id = ?", msg + hint, id);
  }
}

async function submit(row: RequestRow, s: ReturnType<typeof loadSettings>, client: OpenRouterClient): Promise<string> {
  const id = row.id;
  if (!s.publicBaseUrl || !/^https:\/\//i.test(s.publicBaseUrl))
    throw new PipelineError('UPLOAD_BLOCKED', 'The public HTTPS URL of this app is not configured, so the provider cannot fetch the room video.',
      'Admin: start a tunnel (ngrok/cloudflared) and set "Public base URL" under Settings.');

  setStage(id, 'Checking your video');
  let providerFile = row.input_file;
  const inputPath = filePath('inputs', row.input_file);
  const info = await probeVideo(inputPath);
  const reasons = transcodeReasons(info, s.maxVideoMB);
  if (reasons.length) {
    setStage(id, 'Converting your video');
    providerFile = randomName('mp4');
    await transcodeVideo(inputPath, filePath('inputs', providerFile), info, s.maxVideoMB);
  }

  const catalog = await client.listVideoModels();
  const { model } = checkCapability(s.model, catalog, false);
  const maxDur = Math.max(...(model.supported_durations ?? [Infinity]));
  if (info.durationSec > maxDur + 0.5)
    throw new PipelineError('INPUT_INVALID', `Your video is ${info.durationSec.toFixed(1)}s but at most ${maxDur}s is supported.`, 'Please upload a shorter clip.');
  const dur = chooseDuration(info.durationSec, model.supported_durations);
  const aspect = nearestAspectRatio(info.width, info.height, model.supported_aspect_ratios ?? []);
  const est = estimateCost(model, { resolution: s.resolution, duration: dur.duration, aspect });

  const furniture = row.furniture_id ? get<FurnitureRow>('SELECT * FROM furniture WHERE id = ?', row.furniture_id) : undefined;
  if (!furniture) throw new PipelineError('INPUT_INVALID', 'The selected furniture no longer exists.');
  if (s.removeBackground) { setStage(id, 'Preparing furniture photos'); await ensureCutouts(furniture.id); }
  const files = all<{ file: string; cutout_file: string | null }>(
    'SELECT file, cutout_file FROM furniture_images WHERE furniture_id = ? ORDER BY position, id LIMIT 6', furniture.id);
  if (!files.length) files.push({ file: furniture.image_file, cutout_file: null });
  const imageUrls: string[] = [];
  for (const f of files) {
    // Prefer the background-removed photo so the model cannot copy the showroom scene into the room video.
    const { data, info } = await inspectImage(filePath('furniture', (s.removeBackground && f.cutout_file) || f.file), 20);
    imageUrls.push(toDataUrl(data, info.mime));
  }

  const base = furniture.prompt.trim() || `Place the ${furniture.name} naturally in the room at a sensible location, facing the camera.`;
  const instruction = row.note.trim() ? `${base} Customer note: ${row.note.trim()}` : base;
  const prompt = generatePrompt({ instruction, style: 'seedance', imageCount: imageUrls.length });

  setStage(id, 'Submitting to the video model');
  const body = buildVideoRequest({
    model: model.id, prompt, duration: dur.duration, resolution: s.resolution, aspectRatio: aspect,
    videoUrl: `${s.publicBaseUrl}/api/files/inputs/${providerFile}`,
    imageUrls, generateAudio: s.generateAudio,
  });
  const job = await client.submit(body);
  run('UPDATE requests SET job_id = ?, prompt = ?, model = ?, resolution = ?, duration = ?, est_low = ?, est_high = ? WHERE id = ?',
    job.id, prompt, model.id, s.resolution, dur.duration, est?.low ?? null, est?.high ?? null, id);
  return job.id;
}

async function waitForJob(client: OpenRouterClient, jobId: string, id: string): Promise<VideoJob> {
  const start = Date.now();
  for (;;) {
    const job = await client.getJob(jobId);
    if (job.status === 'completed') return job;
    if (job.status === 'failed')
      throw new PipelineError('GENERATION_FAILED', `Generation failed: ${job.error ?? 'no reason given'}`,
        /face|moderat|safety|policy/i.test(job.error ?? '') ? 'The provider may have blocked the content (e.g. real human faces). Try a clip without people.' : undefined);
    if (job.status === 'cancelled' || job.status === 'expired') throw new PipelineError('GENERATION_FAILED', `The job ${job.status}.`);
    if (Date.now() - start > TIMEOUT_MS)
      throw new PipelineError('TIMEOUT', `Timed out waiting for job ${jobId}.`, 'The job may still finish and be billed; an admin can retry it to resume without paying again.');
    setStage(id, job.status === 'pending' ? 'Waiting for the video model' : 'Generating video (this can take a few minutes)');
    await sleep(POLL_MS);
  }
}

/** Admin retry: resumes via existing job id if there is one, otherwise resubmits. */
export function retryRequest(id: string) {
  run("UPDATE requests SET status = 'queued', stage = 'Waiting in queue', error = NULL, completed_at = NULL WHERE id = ?", id);
  enqueue(id);
}

