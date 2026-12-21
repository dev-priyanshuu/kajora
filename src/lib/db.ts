import { neon } from '@neondatabase/serverless';
import bcrypt from 'bcryptjs';

/**
 * Postgres (Neon) access. SQL is written with `?` placeholders and converted to $1, $2, ...
 * Timestamps are stored as ISO-8601 text; counts/sums must be cast (::int / ::float8) because Postgres returns bigint/numeric as strings.
 */
const g = globalThis as unknown as { __sql?: ReturnType<typeof neon>; __ready?: Promise<void> };

function client() {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) throw new Error('DATABASE_URL is not set. Add a Neon Postgres database to the Vercel project (Storage tab) and redeploy.');
  return (g.__sql ??= neon(url));
}
const toPg = (sql: string) => { let i = 0; return sql.replace(/\?/g, () => `$${++i}`); };

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS admins (id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, is_default INT NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS furniture (
     id SERIAL PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', prompt TEXT NOT NULL DEFAULT '',
     active INT NOT NULL DEFAULT 1, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS furniture_images (
     id SERIAL PRIMARY KEY, furniture_id INT NOT NULL REFERENCES furniture(id) ON DELETE CASCADE,
     url TEXT NOT NULL, cutout_url TEXT, position INT NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS requests (
     id TEXT PRIMARY KEY, user_name TEXT NOT NULL, phone TEXT NOT NULL, furniture_id INT, furniture_name TEXT NOT NULL,
     note TEXT NOT NULL DEFAULT '', input_url TEXT NOT NULL, input_duration REAL, input_width INT, input_height INT,
     output_url TEXT, status TEXT NOT NULL DEFAULT 'queued', stage TEXT NOT NULL DEFAULT 'Waiting in queue', error TEXT,
     prompt TEXT, model TEXT, resolution TEXT, duration INT, job_id TEXT, cost DOUBLE PRECISION, est_low DOUBLE PRECISION, est_high DOUBLE PRECISION,
     ip TEXT, lock_until TEXT, checked_at TEXT, created_at TEXT NOT NULL, started_at TEXT, completed_at TEXT)`,
  `ALTER TABLE requests ADD COLUMN IF NOT EXISTS room_length REAL`,
  `ALTER TABLE requests ADD COLUMN IF NOT EXISTS room_width REAL`,
  `ALTER TABLE requests ADD COLUMN IF NOT EXISTS room_unit TEXT`,
  `CREATE INDEX IF NOT EXISTS idx_requests_created ON requests(created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_requests_status ON requests(status)`,
  `CREATE TABLE IF NOT EXISTS hits (key TEXT NOT NULL, at BIGINT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS idx_hits_key ON hits(key, at)`,
];

async function init() {
  const sql = client();
  for (const stmt of SCHEMA) await sql.query(stmt);
  const n = (await sql.query('SELECT COUNT(*)::int AS n FROM admins')) as { n: number }[];
  if (n[0]!.n === 0) {
    await sql.query('INSERT INTO admins (email, password_hash, is_default) VALUES ($1, $2, 1) ON CONFLICT (email) DO NOTHING',
      ['admin@test.com', bcrypt.hashSync('Admin@123', 10)]);
  }
}

function ready() {
  return (g.__ready ??= init().catch((e) => { g.__ready = undefined; throw e; }));
}

export const nowIso = () => new Date().toISOString();

export async function all<T = any>(sql: string, ...p: any[]): Promise<T[]> {
  await ready();
  return (await client().query(toPg(sql), p)) as T[];
}
export async function get<T = any>(sql: string, ...p: any[]): Promise<T | undefined> {
  return (await all<T>(sql, ...p))[0];
}
/** For INSERT/UPDATE/DELETE. Add RETURNING to get rows back. */
export async function run(sql: string, ...p: any[]): Promise<any[]> {
  return all(sql, ...p);
}
