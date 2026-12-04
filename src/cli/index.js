// The command: options in, one answer or one server out.

import { readFileSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { join, resolve } from 'node:path';
import { adapters } from '../adapters/index.js';
import { SCHEMA, merge } from '../core/index.js';
import { readSource } from '../adapter.js';
import { DEMO_PROJECTS, demoFleet, demoProjectAdapters } from '../demo/index.js';
import { loadHosts } from '../hosts/config.js';
import { createFleet } from '../hosts/fleet.js';
import { measure } from '../hosts/metrics.js';
import { projectSources, projectsAbout, readProjects } from '../projects/index.js';
import { safe } from '../server/safe.js';
import { start } from '../start.js';
import { noticeLine } from '../update/watch.js';
import { HELP, readArgs } from './args.js';

const SRC = join(import.meta.dirname, '..');

/** Gives the exit code, or null while the server runs. */
export async function main(args, { print, complain, onStop, update = null }) {
  let options;
  try {
    options = readArgs(args);
  } catch (error) {
    await complain(`${error.message}\nTry runline --help\n`);
    return 2;
  }
  if (options.help) return said(print(HELP));
  if (options.version) return said(print(`${JSON.parse(readFileSync(join(SRC, '../package.json'), 'utf8')).version}\n`));

  const ctx = { root: resolve(options.root ?? process.cwd()), home: homedir(), now: Date.now, ...(options.timeoutMs && { timeoutMs: options.timeoutMs }) };
  let found = null;
  if (!options.demo) {
    try {
      found = await readProjects({ root: ctx.root, file: options.projects, home: ctx.home });
    } catch (error) {
      await complain(`${error.message}\n`);
      return 2;
    }
    // A hub reads only the JSON line of --metrics: problems go to the terminal here only.
    if (!options.metrics) for (const problem of found?.problems ?? []) await complain(`${problem}\n`);
  }
  const sources = options.demo ? demoProjectAdapters(Date.now()) : found ? projectSources(found, ctx.root, () => adapters({ plans: options.plans })) : adapters({ plans: options.plans });
  const projects = options.demo ? DEMO_PROJECTS : found && projectsAbout(found);
  // A hub reads this; it never reads a hosts file, so no machine asks a third one.
  if (options.metrics) return said(print(`${JSON.stringify(await readMachine(sources, ctx))}\n`));
  const notice = update?.notice() ?? null;
  if (options.json) return said(print(`${JSON.stringify({ ...(await readOnce(sources, ctx)), ...(projects && { projects }), ...(notice && { update: notice }) }, null, 2)}\n`));
  if (notice) await complain(`${noticeLine(notice)}\n`);

  let fleet;
  try {
    const loaded = options.demo ? null : await loadHosts({ root: ctx.root, file: options.hosts, hostname: hostname() });
    fleet = loaded ? createFleet({ hosts: loaded.hosts, root: ctx.root }) : demoFleet(Date.now(), Date.now, { projects: true });
    // An old machines file is still read, and a refused fleet.yaml leaves this machine alone on the page: the terminal says which.
    if (loaded?.old) await complain(`${loaded.old}\n`);
    if (loaded?.problems) await complain(`${loaded.problems}\n`);
  } catch (error) {
    await complain(`${error.message}\n`);
    return 2;
  }
  try {
    // The demo answers nothing: its needs are invented, and the folder may be any.
    const readOnly = options.readOnly || options.demo;
    const server = await start({ adapters: sources, root: ctx.root, title: options.demo ? 'Demo' : undefined, port: options.port, open: options.open, readOnly, fleet, projects, print, update: () => update?.notice() ?? null, timeoutMs: ctx.timeoutMs });
    update?.begin();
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

/** What `--json --metrics` prints: the load of this machine and its sources as read, redacted. */
async function readMachine(sources, ctx) {
  const [{ metrics }, snapshots] = await Promise.all([
    measure({ root: ctx.root, now: ctx.now }),
    Promise.all(sources.map((adapter) => readSource(adapter, ctx))),
  ]);
  return { schema: SCHEMA, kind: 'machine', now: ctx.now(), metrics: safe(metrics), snapshots: safe(snapshots) };
}

async function readOnce(sources, ctx) {
  const snapshots = await Promise.all(sources.map((adapter) => readSource(adapter, ctx)));
  return safe(merge(snapshots, { now: ctx.now() }));
}
