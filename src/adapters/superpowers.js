// Superpowers plans: the ledger says which tasks are done, the plan file names them all.

import { realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { folders, readText } from './lib/files.js';
import { places } from './lib/places.js';
import { orElse, snapshot } from './lib/snapshot.js';
import { parseTasks } from './lib/tasks.js';
import { clean, opaque } from './lib/text.js';

const FIRST = /^# SDD ledger\s+(?:—|–|-)\s+plan:\s*(\S.*?)\s*$/;
const COMPLETE = /^complete \(commits [0-9a-f]{4,40}\.\.[0-9a-f]{4,40}, (?:review clean|\d+ parked)\)\s*$/;
const FIX = /^fix round\b/i;
const NOTE = /^(?:minor \(deferred\):|Ruling:|parked\s)/; // they say nothing of the state

/** Done tasks of a ledger: those whose last line is a complete one. */
function readLedger(text) {
  const lines = text.split(/\r?\n/);
  const plan = lines[0].match(FIRST)?.[1] ?? null;
  const done = new Map();
  let unread = plan ? 0 : 1;
  for (const line of lines) {
    const [, number, said] = line.match(/^\s*(?:[-*]\s+)?Task (\d+(?:\.\d+)*):\s*(.*)$/) ?? [];
    if (!number) continue;
    if (NOTE.test(said)) continue;
    done.set(number, COMPLETE.test(said));
    if (!done.get(number) && !FIX.test(said)) unread += 1;
  }
  return { plan, done, unread };
}

/** The plan: its path, its title and every task; null when the file is not inside the folder or has none. */
async function readPlan(place, name) {
  if (!name?.endsWith('.md')) return null;
  try {
    const path = await realpath(resolve(place, name));
    const inside = relative(place, path);
    if (inside.startsWith('..') || isAbsolute(inside)) return null;
    const text = (await readText(path)) ?? '';
    const headings = [...text.matchAll(/^#{2,4} (Task (\d+(?:\.\d+)*)\b.*)$/gm)].map(([, title, number]) => ({ number, title }));
    const list = headings.length ? headings : parseTasks(text).map((t) => ({ number: t.id, title: t.title }));
    return list.length ? { path: inside, title: text.match(/^# (.+)$/m)?.[1] ?? null, list } : null;
  } catch {
    return null;
  }
}

export function superpowersAdapter() {
  const self = { id: 'superpowers', label: 'Superpowers' };
  const sdd = (path) => join(path, '.superpowers', 'sdd');
  return {
    ...self,
    detect: async (ctx) => {
      for (const { path } of await places(ctx)) if ((await orElse(ctx.signal, () => folders(sdd(path)), () => [path])).length) return true;
      return false;
    },
    read: async (ctx) => {
      const out = { plans: [], tasks: [] };
      let skipped = 0;
      const unread = () => { skipped += 1; };
      for (const { path, place } of await places(ctx)) {
        for (const name of await orElse(ctx.signal, () => folders(sdd(path)), () => (unread(), []))) {
          const text = await orElse(ctx.signal, () => readText(join(sdd(path), name, 'progress.md')), () => (unread(), undefined));
          if (text !== null) skipped += addLedger(out, name, place, text, text && (await readPlan(path, readLedger(text).plan)));
        }
      }
      return snapshot(self, ctx, skipped, out);
    },
  };
}

/** Adds the plan of one ledger and its tasks; gives how many of its lines were not understood. */
function addLedger({ plans, tasks }, name, place, text, named) {
  const { plan, done, unread } = text === undefined ? { plan: null, done: new Map(), unread: 0 } : readLedger(text);
  // Two worktrees may hold two plans under the same name.
  const planId = `superpowers:${opaque(name, ...(named ? [named.path, named.title] : [plan]))}`;
  const add = (id, title, isDone) => tasks.push({ id: `${planId}:${id}`, planId, title: clean(title), done: isDone, place });
  plans.push({ id: planId, title: clean(name), place });
  if (text === undefined) add('shut', 'Its ledger cannot be read', false);
  for (const t of named?.list ?? []) add(t.number, t.title, done.get(t.number) ?? false);
  for (const [number, isDone] of done) if (!named?.list.some((t) => t.number === number)) add(number, `Task ${number}`, isDone);
  // The ledger alone does not tell how many tasks there are.
  if (!named && text !== undefined) add('others', 'Other tasks: the plan file cannot be read', false);
  return unread + (plan && !named ? 1 : 0);
}
