import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { all, run, DATA_DIR } from './db';
import { filePath, randomName } from './files';

const exec = promisify(execFile);
const SRC = path.join(process.cwd(), 'tools', 'cutout.swift');
const BIN = path.join(DATA_DIR, 'tools', 'cutout');

let building: Promise<boolean> | undefined;

/** Compiles the macOS Vision helper once. Resolves false where it can't run (non-macOS, no Swift toolchain). */
function ensureBinary(): Promise<boolean> {
  return (building ??= (async () => {
    if (process.platform !== 'darwin' || !fs.existsSync(SRC)) return false;
    if (fs.existsSync(BIN)) return true;
    try {
      await fsp.mkdir(path.dirname(BIN), { recursive: true });
      await exec('swiftc', ['-O', SRC, '-o', BIN], { timeout: 180_000 });
      return true;
    } catch (e) {
      console.warn('[cutout] could not build helper, using original photos:', (e as Error).message.slice(0, 200));
      return false;
    }
  })());
}

/** Removes the background of one furniture photo (subject on plain white, PNG). Returns the new file name, or null. */
export async function makeCutout(file: string): Promise<string | null> {
  if (!(await ensureBinary())) return null;
  const out = randomName('png');
  try {
    await exec(BIN, [filePath('furniture', file), filePath('furniture', out)], { timeout: 60_000 });
    return out;
  } catch {
    await fsp.rm(filePath('furniture', out), { force: true });
    return null;
  }
}

/** Creates missing cut-outs for all photos of an item (idempotent). Safe to call fire-and-forget. */
export async function ensureCutouts(furnitureId: number): Promise<void> {
  const rows = all<{ id: number; file: string }>('SELECT id, file FROM furniture_images WHERE furniture_id = ? AND cutout_file IS NULL', furnitureId);
  for (const r of rows) {
    const c = await makeCutout(r.file);
    if (c) run('UPDATE furniture_images SET cutout_file = ? WHERE id = ?', c, r.id);
  }
}
