import fs from 'node:fs/promises';
import { PipelineError } from './errors';

export type ImageMime = 'image/png' | 'image/jpeg' | 'image/webp';
export interface ImageInfo { mime: ImageMime; sizeBytes: number; extensionMatches: boolean; ext: string }

const ACCEPTED: ImageMime[] = ['image/png', 'image/jpeg', 'image/webp'];

/** Detect the real type from magic bytes (file extensions lie: e.g. WebP saved as .jpg). */
export function sniffImage(buf: Buffer): ImageMime | undefined {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return undefined;
}

const EXT_MIME: Record<string, ImageMime> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };

export async function inspectImage(file: string, maxMB: number): Promise<{ info: ImageInfo; data: Buffer }> {
  const data = await fs.readFile(file).catch(() => { throw new PipelineError('INPUT_INVALID', `Furniture image not found: ${file}`); });
  if (data.length === 0) throw new PipelineError('INPUT_INVALID', 'Furniture image is empty.');
  if (data.length > maxMB * 1024 * 1024)
    throw new PipelineError('FILE_TOO_LARGE', `Furniture image is ${(data.length / 1048576).toFixed(1)} MB (limit ${maxMB} MB).`, 'Resize/compress the image or raise MAX_IMAGE_MB.');
  const mime = sniffImage(data);
  if (!mime || !ACCEPTED.includes(mime))
    throw new PipelineError('UNSUPPORTED_FORMAT', 'Furniture image is not a PNG, JPEG or WebP file.', 'Convert it to PNG/JPEG/WebP.');
  const ext = file.split('.').pop()?.toLowerCase() ?? '';
  return { data, info: { mime, sizeBytes: data.length, ext, extensionMatches: EXT_MIME[ext] === mime } };
}

/** The image is sent byte-for-byte; only the MIME type is corrected. No re-encoding => no appearance change. */
export function toDataUrl(data: Buffer, mime: ImageMime): string {
  return `data:${mime};base64,${data.toString('base64')}`;
}
