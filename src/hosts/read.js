// A config file is read up to a size, never whole first: what is written there is not trusted in length.

import { open } from 'node:fs/promises';

export const MAX_FILE = 256 * 1024;

/** The text of the file. Throws the error of the system, or one with the code `TOO_LONG`. */
export async function readCapped(path, most = MAX_FILE) {
  const handle = await open(path, 'r');
  try {
    const buffer = Buffer.alloc(most + 1);
    let size = 0;
    for (;;) {
      const { bytesRead } = await handle.read(buffer, size, most + 1 - size, null);
      if (!bytesRead) break;
      size += bytesRead;
      if (size > most) throw Object.assign(new Error('the file is too long'), { code: 'TOO_LONG' });
    }
    return buffer.toString('utf8', 0, size);
  } finally {
    await handle.close();
  }
}

/** Words for an error of `readCapped`. */
export const unreadable = (name, error) => (error.code === 'TOO_LONG' ? `${name} is longer than 256 KB: it is not read` : `${name} cannot be read (${error.code ?? 'unknown error'})`);
