import { put, del } from '@vercel/blob';
import crypto from 'node:crypto';

/** Only URLs on this app's own public Blob store are accepted from clients. */
export function isBlobUrl(u: unknown): u is string {
  if (typeof u !== 'string') return false;
  try {
    const url = new URL(u);
    return url.protocol === 'https:' && url.hostname.endsWith('.public.blob.vercel-storage.com');
  } catch { return false; }
}

export async function saveBuffer(pathname: string, data: Buffer, contentType: string): Promise<string> {
  const r = await put(pathname, data, { access: 'public', contentType, addRandomSuffix: true });
  return r.url;
}

export async function removeUrls(urls: (string | null | undefined)[]) {
  const ours = urls.filter(isBlobUrl);
  if (ours.length) await del(ours).catch(() => {});
}

export const newId = () => crypto.randomUUID();
