import crypto from 'node:crypto';
import { get, run } from './db';

export async function getSetting(key: string): Promise<string | undefined> {
  return (await get<{ value: string }>('SELECT value FROM settings WHERE key = ?', key))?.value;
}
export async function setSetting(key: string, value: string) {
  await run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', key, value);
}

let cachedSecret: string | undefined;
/** Secret for signing sessions and encrypting the API key. AUTH_SECRET env wins; otherwise generated once and stored in the DB. */
export async function authSecret(): Promise<string> {
  if (process.env.AUTH_SECRET) return process.env.AUTH_SECRET;
  if (cachedSecret) return cachedSecret;
  let s = await getSetting('auth_secret');
  if (!s) {
    await run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO NOTHING', 'auth_secret', crypto.randomBytes(32).toString('hex'));
    s = await getSetting('auth_secret');
  }
  return (cachedSecret = s!);
}

const key = async () => crypto.createHash('sha256').update(await authSecret()).digest();

export async function encrypt(plain: string): Promise<string> {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', await key(), iv);
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString('base64')).join('.');
}
export async function decrypt(blob: string): Promise<string | undefined> {
  try {
    const [iv, tag, enc] = blob.split('.').map((x) => Buffer.from(x, 'base64'));
    const d = crypto.createDecipheriv('aes-256-gcm', await key(), iv!);
    d.setAuthTag(tag!);
    return Buffer.concat([d.update(enc!), d.final()]).toString('utf8');
  } catch { return undefined; }
}

export interface AppSettings {
  apiKey?: string; model: string; resolution: string;
  generateAudio: boolean; acceptingRequests: boolean; maxVideoSeconds: number;
}

export async function loadSettings(): Promise<AppSettings> {
  const stored = await getSetting('openrouter_api_key');
  const apiKey = (stored && (await decrypt(stored))) || process.env.OPENROUTER_API_KEY?.trim() || undefined;
  const [model, resolution, audio, accepting, maxSec] = await Promise.all(
    ['model', 'resolution', 'generate_audio', 'accepting_requests', 'max_video_seconds'].map(getSetting));
  return {
    apiKey: apiKey && !/^your_api_key$/i.test(apiKey) ? apiKey : undefined,
    model: model || 'bytedance/seedance-2.0',
    resolution: resolution || '720p',
    generateAudio: audio === 'true',
    acceptingRequests: accepting !== 'false',
    maxVideoSeconds: Number(maxSec) || 15,
  };
}

export function maskKey(k?: string): string {
  if (!k) return '';
  return k.length <= 10 ? '••••' : `${k.slice(0, 7)}••••••••${k.slice(-4)}`;
}
