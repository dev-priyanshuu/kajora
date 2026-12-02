/**
 * Browser-side video conversion. iPhones record HEVC (H.265), which many browsers cannot play and the video model may reject.
 * We detect it and re-encode to H.264 MP4 with ffmpeg.wasm before uploading. The converter (~32 MB) is loaded from a CDN only
 * when needed, so normal MP4 uploads are unaffected.
 */

const FFMPEG = 'https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.10/dist/umd';
const CORE = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/esm';

/** True if the MP4/MOV declares an HEVC video track ('hvc1' / 'hev1' sample entry). Scans the head and tail, where the moov box lives. */
export async function isHevc(file: File): Promise<boolean> {
  const CHUNK = 4 * 1024 * 1024;
  const parts = file.size <= CHUNK * 2 ? [file] : [file.slice(0, CHUNK), file.slice(file.size - CHUNK)];
  for (const p of parts) {
    const bytes = new Uint8Array(await p.arrayBuffer());
    for (let i = 0; i + 4 <= bytes.length; i++) {
      const a = bytes[i], b = bytes[i + 1], c = bytes[i + 2], d = bytes[i + 3];
      // 'hvc1' or 'hev1'
      if (a === 0x68 && ((b === 0x76 && c === 0x63 && d === 0x31) || (b === 0x65 && c === 0x76 && d === 0x31))) return true;
    }
  }
  return false;
}

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[data-src="${src}"]`)) return resolve();
    const s = document.createElement('script');
    s.src = src; s.dataset.src = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Could not load the video converter. Check your connection and try again.'));
    document.head.appendChild(s);
  });
}

async function blobUrl(url: string, type: string): Promise<string> {
  const r = await fetch(url);
  if (!r.ok) throw new Error('Could not load the video converter. Check your connection and try again.');
  return URL.createObjectURL(new Blob([await r.blob()], { type }));
}

let ffmpegPromise: Promise<any> | undefined;
function getFFmpeg(): Promise<any> {
  return (ffmpegPromise ??= (async () => {
    await loadScript(`${FFMPEG}/ffmpeg.js`);
    const { FFmpeg } = (window as any).FFmpegWASM;
    const ff = new FFmpeg();
    await ff.load({
      coreURL: await blobUrl(`${CORE}/ffmpeg-core.js`, 'text/javascript'),
      wasmURL: await blobUrl(`${CORE}/ffmpeg-core.wasm`, 'application/wasm'),
      classWorkerURL: await blobUrl(`${FFMPEG}/814.ffmpeg.js`, 'text/javascript'),
    });
    return ff;
  })().catch((e) => { ffmpegPromise = undefined; throw e; }));
}

/** The video model rejects room videos below this pixel count (width × height). */
export const MIN_PIXELS = 407_696;
const TARGET_PIXELS = 720 * 1280;   // enlarge small videos to about 720p
const MAX_SCALE = 6;                // never enlarge more than 6x per side

/** Size to enlarge a low-resolution video to (even dimensions, same aspect ratio), or null if it is too tiny to be usable. */
export function upscaleTarget(w: number, h: number): { width: number; height: number } | null {
  if (!(w > 0 && h > 0)) return null;
  const k = Math.min(MAX_SCALE, Math.sqrt(TARGET_PIXELS / (w * h)));
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  const width = even(w * k), height = even(h * k);
  return width * height >= MIN_PIXELS ? { width, height } : null;
}

/**
 * Re-encodes to H.264/AAC MP4, applying the phone's rotation. Large videos are shrunk to at most 1280 on the long side;
 * pass `enlargeTo` to scale a low-resolution video UP (Lanczos + light sharpening). onProgress receives 0..1.
 */
export async function toH264(file: File, onProgress: (p: number) => void, enlargeTo?: { width: number; height: number }): Promise<File> {
  const ff = await getFFmpeg();
  const onProg = ({ progress }: { progress: number }) => onProgress(Math.max(0, Math.min(1, progress)));
  ff.on('progress', onProg);
  try {
    await ff.writeFile('in', new Uint8Array(await file.arrayBuffer()));
    const code = await ff.exec([
      '-i', 'in',
      '-vf', enlargeTo
        ? `scale=${enlargeTo.width}:${enlargeTo.height}:flags=lanczos,unsharp=5:5:0.6`
        : "scale='min(iw,if(gt(iw,ih),1280,720))':-2",
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', enlargeTo ? '20' : '24', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', 'out.mp4',
    ]);
    if (code !== 0) throw new Error('Could not convert this video. Please try an MP4 (H.264) file.');
    const data = (await ff.readFile('out.mp4')) as Uint8Array;
    if (!data.length) throw new Error('Could not convert this video. Please try an MP4 (H.264) file.');
    return new File([new Uint8Array(data)], 'room.mp4', { type: 'video/mp4' });
  } finally {
    ff.off('progress', onProg);
    await ff.deleteFile('in').catch(() => {});
    await ff.deleteFile('out.mp4').catch(() => {});
  }
}
