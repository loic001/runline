// The files of the page, read once when the server starts. A request only looks
// up a name in this list: it never becomes a path.

import { readFileSync, readdirSync } from 'node:fs';
import { extname, join } from 'node:path';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

/** `places`: [address, folder]. Gives address -> { type, body }. */
export function loadFiles(places) {
  const files = new Map();
  const add = (address, folder) => {
    // Links are neither files nor folders here: nothing outside is listed.
    for (const found of readdirSync(folder, { withFileTypes: true })) {
      const { name } = found;
      const path = join(folder, name);
      const type = TYPES[extname(name)];
      if (name.startsWith('.')) continue;
      if (found.isDirectory()) add(`${address}${name}/`, path);
      else if (found.isFile() && type) files.set(address + (name === 'index.html' ? '' : name), { type: `${type}; charset=utf-8`, body: readFileSync(path) });
    }
  };
  for (const [address, folder] of places) add(address, folder);
  return files;
}
