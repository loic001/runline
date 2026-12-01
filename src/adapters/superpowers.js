// Superpowers plans: the ledger says which tasks are done, the plan file names them all.

import { realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { folders, readText } from './lib/files.js';
import { places } from './lib/places.js';
import { snapshot } from './lib/snapshot.js';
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

/** Every task of the plan, or null when the file is not inside the folder or has none. */
async function readPlan(place, name) {
  if (!name?.endsWith('.md')) return null;
  try {
    const path = await realpath(resolve(place, name));
    const inside = relative(place, path);
    if (inside.startsWith('..') || isAbsolute(inside)) return null;
    const text = (await readText(path)) ?? '';
    const headings = [...text.matchAll(/^#{2,4} (Task (\d+(?:\.\d+)*)\b.*)$/gm)].map(([, title, number]) => ({ number, title }));
    const list = headings.length ? headings : parseTasks(text).map((t) => ({ number: t.id, title: t.title }));
    return list.length ? list : null;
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
      for (const { path } of await places(ctx)) if ((await folders(sdd(path))).length) return true;
      return false;
    },
    read: async (ctx) => {
      const plans = [];
      const tasks = [];
      let skipped = 0;
      for (const { path, place } of await places(ctx)) {
        for (const name of await folders(sdd(path))) {
          const text = await readText(join(sdd(path), name, 'progress.md'));
          if (text === null) continue;
          const { plan, done, unread } = readLedger(text);
          const named = await readPlan(path, plan);
          skipped += unread + (plan && !named ? 1 : 0);
          const planId = `superpowers:${opaque(name)}`;
          plans.push({ id: planId, title: clean(name), place });
          const add = (id, title, isDone) => tasks.push({ id: `${planId}:${id}`, planId, title: clean(title), done: isDone, place });
          for (const t of named ?? []) add(t.number, t.title, done.get(t.number) ?? false);
          for (const [number, isDone] of done) if (!named?.some((t) => t.number === number)) add(number, `Task ${number}`, isDone);
          // The ledger alone does not tell how many tasks there are.
          if (!named) add('others', 'Other tasks: the plan file cannot be read', false);
        }
      }
      return snapshot(self, ctx, skipped, { plans, tasks });
    },
  };
}
