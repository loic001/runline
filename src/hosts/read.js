// A config file is read only when it is a regular file, and up to a size, never whole first:
// a pipe in its place would make the reader wait for ever, and what is written there is
// not trusted in length. Bytes that are not UTF-8 are refused, not guessed.

import { constants } from 'node:fs';
import { lstat, open, stat } from 'node:fs/promises';

export const MAX_FILE = 256 * 1024;

const refusal = (code, message) => Object.assign(new Error(message), { code });

/** True when the path is a regular file, or a link to one. Nothing is opened. */
export const isRegular = (path) => lstat(path).then((seen) => (seen.isSymbolicLink() ? stat(path) : seen)).then((real) => real.isFile(), () => false);

/**
 * The text of the file. Throws the error of the system, or one with the code
 * `NOT_A_FILE`, `TOO_LONG` or `NOT_UTF8`.
 */
export async function readCapped(path, most = MAX_FILE) {
  const seen = await lstat(path);
  if (!(seen.isSymbolicLink() ? await stat(path) : seen).isFile()) throw refusal('NOT_A_FILE', 'it is not a regular file');
  // Opened without waiting, and looked at again once open: what is there may have changed since.
  const handle = await open(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  try {
    if (!(await handle.stat()).isFile()) throw refusal('NOT_A_FILE', 'it is not a regular file');
    const buffer = Buffer.alloc(most + 1);
    let size = 0;
    for (;;) {
      const { bytesRead } = await handle.read(buffer, size, most + 1 - size, null);
      if (!bytesRead) break;
      size += bytesRead;
      if (size > most) throw refusal('TOO_LONG', 'the file is too long');
    }
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, size));
    } catch {
      throw refusal('NOT_UTF8', 'it is not valid UTF-8');
    }
  } finally {
    await handle.close();
  }
}

/** Why a file was not read, in a few words. */
export const why = (error) => ({ NOT_A_FILE: 'it is not a regular file', TOO_LONG: 'it is longer than 256 KB', NOT_UTF8: 'it is not valid UTF-8' }[error.code] ?? null);

/** Words for an error of `readCapped`. */
export const unreadable = (name, error) => ({
  NOT_A_FILE: `${name} is not a regular file: it is not read`,
  TOO_LONG: `${name} is longer than 256 KB: it is not read`,
  NOT_UTF8: `${name} is not valid UTF-8: it is not read`,
}[error.code] ?? `${name} cannot be read (${error.code ?? 'unknown error'})`);
