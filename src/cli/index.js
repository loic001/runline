// The command: options in, one answer or one server out.

import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { adapters } from '../adapters/index.js';
import { merge } from '../core/index.js';
import { readSource } from '../adapter.js';
import { demoAdapters } from '../demo/index.js';
import { loadFiles } from '../server/files.js';
import { serve } from '../server/index.js';
import { safe } from '../server/safe.js';
import { HELP, readArgs } from './args.js';
import { openBrowser } from './open.js';

const PORT = 4180;
const SRC = join(import.meta.dirname, '..');

/** Gives the exit code, or null while the server runs. */
export async function main(args, { print, complain, onStop }) {
  let options;
  try {
    options = readArgs(args);
  } catch (error) {
    await complain(`${error.message}\nTry runline --help\n`);
    return 2;
  }
  if (options.help) return said(print(HELP));
  if (options.version) return said(print(`${JSON.parse(readFileSync(join(SRC, '../package.json'), 'utf8')).version}\n`));

  const sources = options.demo ? demoAdapters(Date.now()) : adapters();
  const ctx = { root: process.cwd(), home: homedir(), now: Date.now };
  if (options.json) return said(print(`${JSON.stringify(await readOnce(sources, ctx), null, 2)}\n`));

  const files = loadFiles([['/', join(SRC, 'web')], ['/core/', join(SRC, 'core')]]);
  try {
    const server = await serve({ adapters: sources, ctx, title: options.demo ? 'Demo' : basename(ctx.root), files, port: options.port ?? PORT, anyPort: options.port === null });
    onStop(() => server.close());
    await print(`${server.address}\nKeep this address to yourself. Ctrl+C to stop.\n`);
    if (options.open) openBrowser(server.invite());
    return null;
  } catch (error) {
    if (error.code !== 'EADDRINUSE') throw error;
    await complain(`Port ${options.port} is already in use. Choose another, or leave --port out.\n`);
    return 1;
  }
}

const said = async (printing) => {
  await printing;
  return 0;
};

async function readOnce(sources, ctx) {
  const snapshots = await Promise.all(sources.map((adapter) => readSource(adapter, ctx)));
  return safe(merge(snapshots, { now: ctx.now() }));
}
