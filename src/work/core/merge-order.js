// Merge order and merge refusals (part D, tasks 5.1, 5.2). Pure.

import { isTasksFile } from './attempts.js';

/** @typedef {import('./types.js').Attempt} Attempt */
/** @typedef {import('./types.js').Merge} Merge */

/** A file is under a folder when it is that folder or sits inside it: `packages/db-tools` is not `packages/db`. */
const inside = (file, folder) => folder === '.' || file === folder || file.startsWith(`${folder}/`);

const guard = (entry) => {
  const folder = entry.replace(/\/+$/, '');
  const source = folder.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*');
  return new RegExp(`^${source}(?:/.*)?$`, 'u');
};

const IN_THE_WAY = new Set(['order', 'depends']);

/**
 * The next merges of one project, up to `batch`, [] when none: none while a merge of the project
 * is `merging`, else among items whose nextRun says merge the one with the longest chain of open
 * tasks behind it first, then the one finished first, then the lowest rank; an item waits while a
 * folder it touched is owned by an item still running. The first pick is the one a batch of one
 * gives. The others come from the same queue, in its order, past the same checks, and touch no
 * file an earlier pick touches: two branches that change one file are not merged under one suite,
 * the second waits for the next merge. The task lists (`tasks.md`) are the exception, their
 * ticks conflict and are merged as a union. Only the attempt of the live lease merges: a
 * `requeued` or superseded attempt never does.
 * @param {{ project: string, merges: Merge[], ready: { item: import('./types.js').Item, attempt: Attempt, touched: string[] }[], running: import('./types.js').Item[] }} view
 * @param {number} [batch]  how many at most, 1 by default
 * @returns {{ item: string, attempt: string }[]}
 */
export function nextMerges(view, batch = 1) {
  if (view.merges.some((merge) => merge.life.state === 'merging')) return [];
  const had = new Set(view.merges.map((merge) => merge.attempt));
  const newest = new Map();
  for (const entry of view.ready) {
    if (entry.attempt.life.state !== 'done' || had.has(entry.attempt.id)) continue;
    const seen = newest.get(entry.item.id);
    if (!seen || seen.attempt.n < entry.attempt.n) newest.set(entry.item.id, entry);
  }
  const running = new Set(view.running.map((item) => item.id));
  const queued = [...newest.values()].toSorted((a, b) => (b.item.behind ?? 0) - (a.item.behind ?? 0)
    || (a.attempt.life.endedAt ?? 0) - (b.attempt.life.endedAt ?? 0)
    || a.item.rank - b.item.rank || a.item.id.localeCompare(b.item.id));
  const free = ({ item, touched }) => {
    const wait = item.wait;
    if (wait && IN_THE_WAY.has(wait.kind)) return false;
    if (wait && running.has(wait.busy)) return false;
    return !view.running.some((other) => other.id !== item.id && other.folders.some((folder) => touched.some((file) => inside(file, folder))));
  };
  const picked = [];
  const held = new Set();
  for (const entry of queued) {
    if (picked.length >= batch) break;
    if (!free(entry) || entry.touched.some((file) => held.has(file) && !isTasksFile(file))) continue;
    picked.push(entry);
    for (const file of entry.touched) held.add(file);
  }
  return picked.map(({ item, attempt }) => ({ item: item.id, attempt: attempt.id }));
}

const BRANCH = /^refs\/heads\//;

/**
 * Why a branch may not be merged, every reason found, [] when none: not the live attempt, a
 * number used by another, a secret the project's checks found, a protected file changed, its
 * task not ticked, a task list changed beyond that tick (`tasks`, from `tasksChanges`), a push
 * of main, dev or the integration branch from an attempt. `rule` is a stable word, `file` says
 * what it is about (a file, `migrations 15`, a branch), null when it is about the attempt.
 * @param {{ attempt: Attempt, live: boolean, changed: string[], protect: string[], numbers: { resource: string, number: number, usedBy: string | null }[], secrets: string[], tasks: { file: string, ticks: boolean, others: string[] }, pushedTo: string[], integration: string }} facts
 * @returns {{ rule: string, file: string | null }[]}
 */
export function refusals(facts) {
  const found = [];
  if (!facts.live) found.push({ rule: 'expired-attempt', file: null });
  const guards = facts.protect.map(guard);
  for (const file of facts.changed) if (guards.some((shape) => shape.test(file))) found.push({ rule: 'protected-file', file });
  for (const { resource, number, usedBy } of facts.numbers) if (usedBy !== null) found.push({ rule: 'number-used', file: `${resource} ${number}` });
  for (const file of facts.secrets) found.push({ rule: 'secret', file });
  if (!facts.tasks.ticks && !facts.tasks.others.includes(facts.tasks.file)) found.push({ rule: 'not-ticked', file: facts.tasks.file });
  for (const file of facts.tasks.others) found.push({ rule: 'tasks-file', file });
  const never = new Set(['main', 'dev', facts.integration]);
  for (const pushed of facts.pushedTo) {
    const name = pushed.replace(BRANCH, '');
    if (never.has(name)) found.push({ rule: 'protected-branch', file: name });
  }
  return found;
}
