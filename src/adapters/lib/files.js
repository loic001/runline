// The only place where adapters open files. Read only, and never an env file.

import { open, readdir, realpath, stat } from 'node:fs/promises';
import { basename } from 'node:path';

const PIECE = 64 * 1024;
const LONGEST = 8 * 1024 * 1024;
const NOT_THERE = new Set(['ENOENT', 'ENOTDIR', 'ELOOP']);

/** .env, .env.local, .envrc, prod.env, app.env.local */
export const isEnvFile = (path) => /^\.env(\.|rc$|$)|\.env(\.[\w-]+)?$/i.test(basename(path));

/** Null when something is not there; other faults are thrown. */
async function orNull(work) {
  try {
    return await work();
  } catch (error) {
    if (NOT_THERE.has(error.code)) return null;
    throw error;
  }
}

/** Size and time of a regular file, with its real path; null for anything else. */
export const fileInfo = (path) => orNull(async () => {
  const real = await realpath(path);
  if (isEnvFile(real) || isEnvFile(path)) return null;
  const found = await stat(real);
  return found.isFile() ? { path: real, size: found.size, mtimeMs: found.mtimeMs, ino: found.ino } : null;
});

export async function readText(path, longest = 2 * 1024 * 1024) {
  const info = await fileInfo(path);
  if (!info) return null;
  if (info.size > longest) throw new Error(`${basename(path)} is too large`);
  return orNull(async () => {
    const handle = await open(info.path);
    try {
      return await handle.readFile('utf8');
    } finally {
      await handle.close();
    }
  });
}

const list = async (path, keep) => ((await orNull(() => readdir(path, { withFileTypes: true }))) ?? []).filter(keep).map((e) => e.name).sort();
export const folders = (path) => list(path, (e) => e.isDirectory());
export const files = (path) => list(path, (e) => e.isFile());

/**
 * One line at a time, whatever the size of the file: `{ text }`, `{ text, partial }`
 * for a last line without its end, `{ tooLong }` for a line over `longest` bytes.
 */
export async function* eachLine(path, { from = 0, piece = PIECE, longest = LONGEST, signal } = {}) {
  const info = await fileInfo(path);
  if (!info) return;
  const handle = await orNull(() => open(info.path));
  if (!handle) return;
  try {
    // One byte earlier, to know whether `from` is the start of a line.
    let position = Math.max(0, from - 1);
    let dropping = from > 0;
    let tooLong = false;
    let held = [];
    let size = 0;
    const buffer = Buffer.allocUnsafe(piece);
    const take = (more) => {
      const text = Buffer.concat([...held, more]).toString('utf8');
      held = [];
      size = 0;
      return text;
    };
    for (;;) {
      signal?.throwIfAborted();
      const { bytesRead } = await handle.read(buffer, 0, piece, position);
      if (!bytesRead) break;
      position += bytesRead;
      let start = 0;
      for (let end; (end = buffer.subarray(0, bytesRead).indexOf(10, start)) >= 0; start = end + 1) {
        const line = take(buffer.subarray(start, end));
        if (dropping) dropping = false;
        else if (tooLong || line.length > longest) yield { tooLong: true };
        else yield { text: line };
        tooLong = false;
      }
      const rest = buffer.subarray(start, bytesRead);
      if (dropping || tooLong) continue;
      held.push(Buffer.from(rest));
      size += rest.length;
      if (size > longest) {
        held = [];
        size = 0;
        tooLong = true;
      }
    }
    if (tooLong) yield { tooLong: true };
    else if (size && !dropping) yield { text: take(Buffer.alloc(0)), partial: true };
  } finally {
    await handle.close();
  }
}
