import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';

export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'data'));
for (const d of ['', 'inputs', 'outputs', 'furniture']) fs.mkdirSync(path.join(DATA_DIR, d), { recursive: true });

const g = globalThis as unknown as { __db?: DatabaseSync };

function open(): DatabaseSync {
  const db = new DatabaseSync(path.join(DATA_DIR, 'app.db'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS admins (
      id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL, is_default INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS furniture (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
      image_file TEXT NOT NULL, prompt TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS furniture_images (
      id INTEGER PRIMARY KEY AUTOINCREMENT, furniture_id INTEGER NOT NULL REFERENCES furniture(id) ON DELETE CASCADE,
      file TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS requests (
      id TEXT PRIMARY KEY, user_name TEXT NOT NULL, phone TEXT NOT NULL,
      furniture_id INTEGER, furniture_name TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
      input_file TEXT NOT NULL, output_file TEXT,
      status TEXT NOT NULL DEFAULT 'queued', stage TEXT NOT NULL DEFAULT 'Waiting in queue', error TEXT,
      prompt TEXT, model TEXT, resolution TEXT, duration INTEGER, job_id TEXT,
      cost REAL, est_low REAL, est_high REAL, ip TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')), started_at TEXT, completed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_requests_created ON requests(created_at);
    CREATE INDEX IF NOT EXISTS idx_requests_status ON requests(status);
  `);
  if (!(db.prepare('PRAGMA table_info(furniture_images)').all() as { name: string }[]).some((c) => c.name === 'cutout_file'))
    db.exec('ALTER TABLE furniture_images ADD COLUMN cutout_file TEXT');
  db.exec(`INSERT INTO furniture_images (furniture_id, file, position)
    SELECT id, image_file, 0 FROM furniture WHERE id NOT IN (SELECT furniture_id FROM furniture_images)`);
  const has = db.prepare('SELECT COUNT(*) AS n FROM admins').get() as { n: number };
  if (has.n === 0) {
    db.prepare('INSERT INTO admins (email, password_hash, is_default) VALUES (?, ?, 1)')
      .run('admin@test.com', bcrypt.hashSync('Admin@123', 10));
  }
  return db;
}

export function db(): DatabaseSync {
  return (g.__db ??= open());
}

export const all = <T = any>(sql: string, ...p: any[]) => db().prepare(sql).all(...p) as T[];
export const get = <T = any>(sql: string, ...p: any[]) => db().prepare(sql).get(...p) as T | undefined;
export const run = (sql: string, ...p: any[]) => db().prepare(sql).run(...p);
