// What the command does, for a script with its own adapters.

import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { openBrowser } from './cli/open.js';
import { loadFiles } from './server/files.js';
import { serve } from './server/index.js';

const PORT = 4180;
const here = (folder) => join(import.meta.dirname, folder);

/**
 * Serve the page and print its address. Without `port`, 4180 or any free one.
 * `readOnly`: the page cannot answer what waits in runline.needs.md.
 * `fleet`: the machines to show (createFleet of runline/hosts); none by default.
 * `projects`: `{ list: [{ id, label }], people }` when the adapters read several projects.
 * `update`: a function that gives `{ current, latest }` when main moved past this install, else null; the page says it.
 * `timeoutMs`: how long a source may take to answer (readSource); 20 s by default.
 * Gives `{ address, invite, port, close }`.
 */
export async function start({ adapters, root = process.cwd(), title = basename(root), port = null, open = false, readOnly = false, fleet = null, projects = null, update = () => null, timeoutMs, print = (text) => process.stdout.write(text) }) {
  const twice = adapters.find((a, i) => adapters.findIndex((b) => b.id === a.id) !== i);
  if (twice) throw new Error(`two adapters are called ${twice.id}`);
  const files = loadFiles([['/web/', here('web')], ['/core/', here('core')], ['/work/core/', here('work/core')]]);
  const ctx = { root, home: homedir(), now: Date.now, ...(timeoutMs && { timeoutMs }) };
  const server = await serve({ adapters, ctx, title, files, port: port ?? PORT, anyPort: port === null, readOnly, fleet, projects, update });
  await print(`${server.address}\nKeep this address to yourself. Ctrl+C to stop.\n`);
  if (open) openBrowser(server.invite());
  return server;
}
