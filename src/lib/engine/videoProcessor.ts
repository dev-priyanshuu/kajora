import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import { PipelineError } from './errors';

const run = promisify(execFile);

export interface VideoInfo {
  durationSec: number; width: number; height: number; fps: number;
  codec: string; container: string; sizeBytes: number; hasAudio: boolean;
}

async function exec(cmd: string, args: string[]) {
  try {
    return await run(cmd, args, { maxBuffer: 64 * 1024 * 1024 });
  } catch (e: any) {
    if (e.code === 'ENOENT') throw new PipelineError('FFMPEG_MISSING', `${cmd} not found on PATH.`, 'Install FFmpeg (e.g. `brew install ffmpeg`).');
    throw new PipelineError('INPUT_INVALID', `${cmd} failed: ${String(e.stderr ?? e.message).split('\n').slice(-4).join(' ').trim()}`,
      cmd === 'ffprobe' ? 'The file is not a readable video.' : undefined);
  }
}

export function parseFps(r: string | undefined): number {
  if (!r) return 0;
  const [a, b] = r.split('/').map(Number);
  return b ? (a ?? 0) / b : (a ?? 0);
}

/** Pure parser for `ffprobe -show_format -show_streams -print_format json` output. */
export function parseProbe(json: any, sizeBytes: number): VideoInfo {
  const v = (json.streams ?? []).find((s: any) => s.codec_type === 'video');
  if (!v) throw new PipelineError('INPUT_INVALID', 'No video stream found in file.');
  let w = Number(v.width), h = Number(v.height);
  const rot = Number(v.side_data_list?.find((d: any) => d.rotation !== undefined)?.rotation ?? v.tags?.rotate ?? 0);
  if (Math.abs(rot) % 180 === 90) [w, h] = [h, w];
  const duration = Number(json.format?.duration ?? v.duration);
  return {
    durationSec: duration, width: w, height: h,
    fps: parseFps(v.avg_frame_rate !== '0/0' ? v.avg_frame_rate : v.r_frame_rate),
    codec: v.codec_name, container: String(json.format?.format_name ?? ''), sizeBytes,
    hasAudio: (json.streams ?? []).some((s: any) => s.codec_type === 'audio'),
  };
}

export async function probeVideo(file: string): Promise<VideoInfo> {
  const stat = await fs.stat(file).catch(() => { throw new PipelineError('INPUT_INVALID', `Video not found: ${file}`); });
  const { stdout } = await exec('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-print_format', 'json', file]);
  const info = parseProbe(JSON.parse(stdout), stat.size);
  if (!(info.durationSec > 0)) throw new PipelineError('INPUT_INVALID', 'Could not determine video duration.');
  return info;
}

/** Decide whether the provider-bound copy must be transcoded. Original is never modified. */
export function transcodeReasons(info: VideoInfo, maxVideoMB: number): string[] {
  const reasons: string[] = [];
  if (info.sizeBytes > maxVideoMB * 1024 * 1024) reasons.push(`file is ${(info.sizeBytes / 1048576).toFixed(1)} MB (> ${maxVideoMB} MB)`);
  if (!/mp4|mov/.test(info.container)) reasons.push(`container "${info.container}" is not mp4/mov`);
  if (info.codec !== 'h264') reasons.push(`codec "${info.codec}" is not h264`);
  return reasons;
}

/** Re-encode a copy as H.264/AAC mp4, keeping aspect ratio (even dimensions). Scales down only if needed to hit size. */
export async function transcodeVideo(input: string, output: string, info: VideoInfo, maxVideoMB: number): Promise<void> {
  const targetBits = (maxVideoMB * 0.85 * 8 * 1024 * 1024) / info.durationSec;
  const crfArgs = ['-crf', '18'];
  const args = ['-y', '-v', 'error', '-i', input, '-map', '0:v:0', '-map', '0:a?', '-c:v', 'libx264', ...crfArgs,
    '-maxrate', String(Math.floor(targetBits)), '-bufsize', String(Math.floor(targetBits * 2)),
    '-pix_fmt', 'yuv420p', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', output];
  await exec('ffmpeg', args);
}

export async function checkPlayable(file: string): Promise<void> {
  await exec('ffmpeg', ['-v', 'error', '-i', file, '-f', 'null', '-']);
}

/** Greatest-common-divisor aspect ratio snapped to the nearest provider-supported ratio. */
export function nearestAspectRatio(w: number, h: number, supported: string[]): string | undefined {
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

export interface QualityHeuristics { meanFrameDiff: number; maxFrameDiff: number; flickerSuspected: boolean; ssimVsOriginal?: number }

/** Heuristic only: luma frame-to-frame diff (YDIF) + SSIM against the original. NOT a quality verdict. */
export async function qualityHeuristics(output: string, original: string): Promise<QualityHeuristics> {
  const { stderr } = await exec('ffmpeg', ['-hide_banner', '-i', output, '-vf', 'signalstats,metadata=print:key=lavfi.signalstats.YDIF', '-an', '-f', 'null', '-']);
  const ydif = [...stderr.matchAll(/YDIF=([0-9.]+)/g)].map((m) => Number(m[1]));
  const mean = ydif.length ? ydif.reduce((a, b) => a + b, 0) / ydif.length : 0;
  const max = ydif.length ? Math.max(...ydif) : 0;
  let ssim: number | undefined;
  try {
    const out = await exec('ffmpeg', ['-hide_banner', '-i', output, '-i', original, '-filter_complex',
      '[0:v]scale=360:-2,setpts=PTS-STARTPTS[a];[1:v]scale=360:-2,setpts=PTS-STARTPTS[b];[a][b]ssim', '-f', 'null', '-']);
    const m = out.stderr.match(/All:([0-9.]+)/g)?.pop()?.match(/All:([0-9.]+)/);
    if (m) ssim = Number(m[1]);
  } catch { /* optional */ }
  return { meanFrameDiff: mean, maxFrameDiff: max, flickerSuspected: mean > 0 && max > Math.max(mean * 6, 12), ssimVsOriginal: ssim };
}

/** Contact sheet (8 evenly spaced frames) for manual review. */
export async function contactSheet(video: string, out: string, durationSec: number): Promise<void> {
  const fps = (8 / Math.max(durationSec, 1)).toFixed(4);
  await exec('ffmpeg', ['-y', '-v', 'error', '-i', video, '-vf', `fps=${fps},scale=240:-2,tile=8x1`, '-frames:v', '1', out]);
}
