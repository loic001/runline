// OpenSpec changes and their tasks. The files give the tasks of every worktree;
// `openspec list --json` says which changes are active here and checks the counts.

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileInfo, files, folders, readText } from './lib/files.js';
import { parseLane } from './lib/lanes.js';
import { memo } from './lib/memo.js';
import { places } from './lib/places.js';
import { run } from './lib/run.js';
import { inTurns, orElse, snapshot } from './lib/snapshot.js';
import { parseTasks } from './lib/tasks.js';
import { readTicks, tickKey } from './lib/ticks.js';
import { clean, opaque } from './lib/text.js';

/** The command unpacks files in a data folder: it gets one that is thrown away. */
async function openspecList({ root, signal }) {
  const data = await mkdtemp(join(tmpdir(), 'runline-openspec-'));
  try {
    return await run('openspec', ['list', '--json'], { cwd: root, signal, env: { OPENSPEC_TELEMETRY: '0', DO_NOT_TRACK: '1', XDG_DATA_HOME: data } });
  } finally {
    await rm(data, { recursive: true, force: true });
  }
}

const isCount = (v) => Number.isInteger(v) && v >= 0;
const isListed = (c) => typeof c?.name === 'string' && isCount(c.completedTasks) && isCount(c.totalTasks);

/**
 * What the lane files of one place say, `loop/lanes/*.md`; what cannot be read is left.
 * `parse(text)` is asked once per file until it changes: a run may have thousands of them.
 */
async function lanesIn(ctx, path, kept, parse) {
  const folder = join(path, 'loop', 'lanes');
  const names = await orElse(ctx.signal, () => files(folder), () => []);
  return inTurns(names.filter((name) => name.endsWith('.md')), (name) => orElse(ctx.signal, async () => {
    const info = await fileInfo(join(folder, name));
    return info && kept.get(info, async () => parse(await readText(info.path, 512 * 1024)));
  }, () => null));
}

/** `{ starts, blocked }` of every lane file, each by `change\0id`. A line whose change cannot be told is left. */
function lanesOf(saids, changes) {
  const ids = Map.groupBy(changes.flatMap((c) => c.tasks.map((t) => [c.name, t.id])), ([, id]) => id);
  const starts = new Map();
  const blocked = new Map();
  for (const said of saids.filter(Boolean)) {
    const keyOf = ({ change, id }) => {
      const owners = [...new Set((ids.get(id) ?? []).map(([name]) => name))];
      const name = change ?? (owners.length === 1 ? owners[0] : null);
      return name && `${name}\0${id}`;
    };
    for (const s of said.starts) {
      const key = keyOf(s);
      if (key && !(starts.get(key) <= s.at)) starts.set(key, s.at);
    }
    for (const b of said.blocked) {
      const key = keyOf(b);
      if (key && !blocked.has(key)) blocked.set(key, b.text);
    }
  }
  return { starts, blocked };
}

export function openspecAdapter({ list = openspecList, ticks = readTicks } = {}) {
  const self = { id: 'openspec', label: 'OpenSpec' };
  const changesIn = (path) => join(path, 'openspec', 'changes');
  let last = {}; // the last answer of the command, kept until a file changes
  let ticked = {}; // the ticks of the history, kept until a head moves
  let titles = new Map(); // each title made safe, kept while a read still meets it
  let lanes = { mark: null, kept: memo() }; // what each lane file says, kept until it or the changes change

  /** `clean` once per title: the same tasks are in every worktree, and the search for secrets is slow. */
  const told = (seen) => (text) => {
    if (!seen.has(text)) seen.set(text, titles.has(text) ? titles.get(text) : clean(text));
    return seen.get(text);
  };

  async function tickTimes(ctx, all) {
    const mark = JSON.stringify([ctx.root, all.map((p) => p.head ?? null)]);
    if (!all.some((p) => p.head)) return null; // not a repository
    if (ticked.mark !== mark) {
      let answer = null;
      try {
        answer = await ticks(ctx);
      } catch {
        ctx.signal?.throwIfAborted();
        answer = undefined;
      }
      ticked = { mark, answer };
    }
    return ticked.answer; // null: no history; undefined: it could not be read
  }

  async function listed(ctx, names) {
    const infos = await Promise.all(names.map((name) => orElse(ctx.signal, () => fileInfo(join(changesIn(ctx.root), name, 'tasks.md')), () => null)));
    const mark = JSON.stringify([ctx.root, names, infos]);
    if (last.mark !== mark) {
      let answer;
      try {
        const text = await list(ctx);
        answer = text === null ? null : JSON.parse(text).changes;
        if (answer !== null && !(Array.isArray(answer) && answer.every(isListed))) answer = undefined;
      } catch {
        ctx.signal?.throwIfAborted();
      }
      last = { mark, answer };
    }
    return last.answer; // null: not installed; undefined: could not be read
  }

  /** The changes of one place, null when they cannot be listed. */
  async function readPlace(ctx, { path, place }) {
    const names = await orElse(ctx.signal, () => folders(changesIn(path)), () => null);
    return names && inTurns(names.filter((name) => name !== 'archive'), (name) => orElse(ctx.signal, async () => {
      const text = await readText(join(changesIn(path), name, 'tasks.md'));
      const tasks = parseTasks(text ?? '');
      return { name, place, tasks, odd: Boolean(text?.trim()) && !tasks.length };
    }, () => ({ name, place, tasks: [], shut: true })));
  }

  return {
    ...self,
    detect: async ({ root }) => (await folders(join(root, 'openspec'))).includes('changes'),
    read: async (ctx) => {
      const all = await places(ctx);
      let skipped = 0;
      const unread = () => { skipped += 1; };
      const old = await orElse(ctx.signal, () => folders(join(changesIn(ctx.root), 'archive')), () => (unread(), []));
      const archived = new Set(old.map((name) => name.replace(/^\d{4}-\d{2}-\d{2}-/, '')));
      const read = await inTurns(all, (p) => readPlace(ctx, p));
      const here = read[0] ?? [];
      const others = read.slice(1).flatMap((changes) => changes ?? []).filter((c) => !archived.has(c.name));
      const closed = all.filter((_, i) => read[i] === null).map((p) => ({ id: `closed-${opaque(p.path)}`, title: `The tasks of ${p.place} cannot be read`, done: false }));
      skipped += closed.length;
      const known = await listed(ctx, here.map((c) => c.name));
      if (known === undefined) unread();
      const history = await tickTimes(ctx, all);
      if (history === undefined) unread();
      skipped += history?.skipped ?? 0;
      const changes = [...here, ...others];
      const names = [...new Set(changes.map((c) => c.name))];
      const mark = JSON.stringify(names);
      if (lanes.mark !== mark) lanes = { mark, kept: memo() };
      const byText = new Map(); // the worktrees of a run hold the same lane files
      const parse = (text) => {
        if (text === null) return null;
        if (!byText.has(text)) byText.set(text, parseLane(text, names));
        return byText.get(text);
      };
      const said = lanesOf((await inTurns(all, (p) => lanesIn(ctx, p.path, lanes.kept, parse))).flat(), changes);
      lanes.kept.turn();

      const plans = [];
      const tasks = [];
      const seen = new Map();
      const tidy = told(seen);
      const add = (change) => {
        const planId = `openspec:${/^[A-Za-z0-9][\w-]{0,80}$/.test(change.name) ? change.name : opaque(change.name)}`;
        // What is not known keeps the plan open.
        const gaps = change.shut ? [{ id: 'shut', title: 'Its tasks cannot be read', done: false }] : [];
        const listed = change.place === here[0]?.place ? known?.find((c) => c.name === change.name) : null;
        const done = change.tasks.filter((t) => t.done).length;
        if (!change.shut && listed && (listed.totalTasks !== change.tasks.length || listed.completedTasks !== done)) gaps.push({ id: 'not-read', title: `OpenSpec counts ${listed.completedTasks} of ${listed.totalTasks} done`, done: false });
        if (gaps.length || (change.odd && !listed && here.includes(change))) unread();
        plans.push({ id: planId, title: clean(change.name), place: change.place });
        for (const t of [...change.tasks, ...gaps, ...closed]) {
          const task = { id: `${planId}:${t.id}`, planId, title: tidy(t.title) ?? t.id, done: t.done, place: change.place };
          const tickedAt = t.done ? history?.ticks.get(tickKey(change.name, t.title)) : undefined;
          const laneAt = said.starts.get(`${change.name}\0${t.id}`);
          const blocked = said.blocked.get(`${change.name}\0${t.id}`);
          if (tickedAt !== undefined) task.tickedAt = tickedAt;
          if (laneAt !== undefined) task.laneAt = laneAt;
          if (blocked) task.blocked = clean(blocked, 200) ?? 'blocked';
          tasks.push(task);
        }
      };
      for (const change of changes) add(change);
      titles = seen;
      return snapshot(self, ctx, skipped, { plans, tasks });
    },
  };
}
