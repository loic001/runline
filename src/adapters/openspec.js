// OpenSpec changes and their tasks. The files give the tasks of every worktree;
// `openspec list --json` says which changes are active here and checks the counts.

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileInfo, folders, readText } from './lib/files.js';
import { places } from './lib/places.js';
import { run } from './lib/run.js';
import { inTurns, snapshot } from './lib/snapshot.js';
import { parseTasks } from './lib/tasks.js';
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

export function openspecAdapter({ list = openspecList } = {}) {
  const self = { id: 'openspec', label: 'OpenSpec' };
  const changesIn = (path) => join(path, 'openspec', 'changes');
  let last = {}; // the last answer of the command, kept until a file changes

  async function listed(ctx, names) {
    const infos = await Promise.all(names.map((name) => fileInfo(join(changesIn(ctx.root), name, 'tasks.md'))));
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

  async function readPlace(ctx, { path, place }) {
    const names = (await folders(changesIn(path))).filter((name) => name !== 'archive');
    return inTurns(names, async (name) => {
      const text = await readText(join(changesIn(path), name, 'tasks.md'));
      const tasks = parseTasks(text ?? '');
      return { name, place, tasks, odd: Boolean(text?.trim()) && !tasks.length };
    });
  }

  return {
    ...self,
    detect: async ({ root }) => (await folders(join(root, 'openspec'))).includes('changes'),
    read: async (ctx) => {
      const all = await places(ctx);
      const archived = new Set((await folders(join(changesIn(ctx.root), 'archive'))).map((name) => name.replace(/^\d{4}-\d{2}-\d{2}-/, '')));
      const [here, ...others] = await inTurns(all, (p) => readPlace(ctx, p));
      const known = await listed(ctx, here.map((c) => c.name));
      let skipped = known === undefined ? 1 : 0;

      const plans = [];
      const tasks = [];
      const add = (change, extra = []) => {
        const planId = `openspec:${/^[A-Za-z0-9][\w-]{0,80}$/.test(change.name) ? change.name : opaque(change.name)}`;
        plans.push({ id: planId, title: clean(change.name), place: change.place });
        for (const t of [...change.tasks, ...extra]) tasks.push({ id: `${planId}:${t.id}`, planId, title: clean(t.title) ?? t.id, done: t.done, place: change.place });
      };
      for (const change of here) {
        const told = known?.find((c) => c.name === change.name);
        const done = change.tasks.filter((t) => t.done).length;
        const differs = told && (told.totalTasks !== change.tasks.length || told.completedTasks !== done);
        if (differs || (change.odd && !told)) skipped += 1;
        add(change, differs ? [{ id: 'not-read', title: `OpenSpec counts ${told.completedTasks} of ${told.totalTasks} done`, done: false }] : []);
      }
      for (const change of others.flat()) if (!archived.has(change.name)) add(change);
      return snapshot(self, ctx, skipped, { plans, tasks });
    },
  };
}
