import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR } from './db';
import { sniffImage } from './engine/imageProcessor';

export type FileKind = 'inputs' | 'outputs' | 'furniture';
export const SAFE_NAME = /^[A-Za-z0-9._-]{1,120}$/;

export const filePath = (kind: FileKind, name: string) => path.join(DATA_DIR, kind, name);
export const fileUrl = (kind: FileKind, name?: string | null) => (name ? `/api/files/${kind}/${name}` : null);

export function randomName(ext: string) {
  return `${crypto.randomUUID()}.${ext}`;
}

export async function saveUpload(kind: FileKind, file: File, ext: string): Promise<string> {
  const name = randomName(ext);
  await fsp.writeFile(filePath(kind, name), Buffer.from(await file.arrayBuffer()));
  return name;
}

export async function removeFile(kind: FileKind, name?: string | null) {
  if (name && SAFE_NAME.test(name)) await fsp.rm(filePath(kind, name), { force: true });
}

/** Furniture images are validated by magic bytes, not by the filename or declared MIME. */
export async function saveFurnitureImage(file: File): Promise<string> {
  const buf = Buffer.from(await file.arrayBuffer());
  const mime = sniffImage(buf);
  if (!mime) throw new Error('Image must be a PNG, JPEG or WebP file.');
  if (buf.length > 10 * 1024 * 1024) throw new Error('Image must be under 10 MB.');
  const ext = mime === 'image/png' ? 'png' : mime === 'image/jpeg' ? 'jpg' : 'webp';
  const name = randomName(ext);
  await fsp.writeFile(filePath('furniture', name), buf);
  return name;
}

export const exists = (p: string) => fs.existsSync(p);
