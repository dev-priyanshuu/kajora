import crypto from 'node:crypto';
import { get, run } from './db';

export function getSetting(key: string): string | undefined {
  return get<{ value: string }>('SELECT value FROM settings WHERE key = ?', key)?.value;
}
export function setSetting(key: string, value: string) {
  run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value);
}

/** Secret for signing sessions and encrypting the API key. Env wins; otherwise generated once and stored in the DB. */
export function authSecret(): string {
  if (process.env.AUTH_SECRET) return process.env.AUTH_SECRET;
  let s = getSetting('auth_secret');
  if (!s) { s = crypto.randomBytes(32).toString('hex'); setSetting('auth_secret', s); }
  return s;
}

const key = () => crypto.createHash('sha256').update(authSecret()).digest();

export function encrypt(plain: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString('base64')).join('.');
}
export function decrypt(blob: string): string | undefined {
  try {
    const [iv, tag, enc] = blob.split('.').map((x) => Buffer.from(x, 'base64'));
    const d = crypto.createDecipheriv('aes-256-gcm', key(), iv!);
    d.setAuthTag(tag!);
    return Buffer.concat([d.update(enc!), d.final()]).toString('utf8');
  } catch { return undefined; }
}

export interface AppSettings {
  apiKey?: string; model: string; resolution: string; publicBaseUrl?: string;
  generateAudio: boolean; acceptingRequests: boolean; removeBackground: boolean; maxVideoMB: number; maxVideoSeconds: number;
}

export function loadSettings(): AppSettings {
  const enc = getSetting('openrouter_api_key');
  const apiKey = (enc && decrypt(enc)) || process.env.OPENROUTER_API_KEY?.trim() || undefined;
  return {
    apiKey: apiKey && !/^your_api_key$/i.test(apiKey) ? apiKey : undefined,
    model: getSetting('model') || 'bytedance/seedance-2.0',
    resolution: getSetting('resolution') || '720p',
    publicBaseUrl: (getSetting('public_base_url') || process.env.PUBLIC_BASE_URL || '').trim().replace(/\/$/, '') || undefined,
    generateAudio: getSetting('generate_audio') === 'true',
    acceptingRequests: getSetting('accepting_requests') !== 'false',
    removeBackground: getSetting('remove_bg') !== 'false',
    maxVideoMB: Number(getSetting('max_video_mb')) || 30,
    maxVideoSeconds: Number(getSetting('max_video_seconds')) || 15,
  };
}

export function maskKey(k?: string): string {
  if (!k) return '';
  return k.length <= 10 ? '••••' : `${k.slice(0, 7)}••••••••${k.slice(-4)}`;
}
