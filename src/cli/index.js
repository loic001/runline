// The command: options in, one answer or one server out.

import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { adapters } from '../adapters/index.js';
import { merge } from '../core/index.js';
import { readSource } from '../adapter.js';
import { demoAdapters } from '../demo/index.js';
import { projectSources, projectsAbout, readProjects } from '../projects/index.js';
import { safe } from '../server/safe.js';
import { start } from '../start.js';
import { HELP, readArgs } from './args.js';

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

  const ctx = { root: process.cwd(), home: homedir(), now: Date.now };
  let found = null;
  if (!options.demo) {
    try {
      found = await readProjects({ root: ctx.root, file: options.projects, home: ctx.home });
    } catch (error) {
      await complain(`${error.message}\n`);
      return 2;
    }
    for (const problem of found?.problems ?? []) await complain(`${problem}\n`);
  }
  const sources = options.demo ? demoAdapters(Date.now()) : found ? projectSources(found, ctx.root, adapters) : adapters();
  const projects = found && projectsAbout(found);
  if (options.json) return said(print(`${JSON.stringify({ ...(await readOnce(sources, ctx)), ...(projects && { projects }) }, null, 2)}\n`));

  try {
    // The demo answers nothing: its needs are invented, and the folder may be any.
    const readOnly = options.readOnly || options.demo;
    const server = await start({ adapters: sources, root: ctx.root, title: options.demo ? 'Demo' : undefined, port: options.port, open: options.open, readOnly, projects, print });
    onStop(() => server.close());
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
