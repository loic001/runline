// pstack plans: the checklist an agent keeps while it works, `todo.md` or `.audit/<task>.todo.md`.

import { realpath } from 'node:fs/promises';
import { basename, isAbsolute, join, relative } from 'node:path';
import { files, readText } from './lib/files.js';
import { places } from './lib/places.js';
import { orElse, snapshot } from './lib/snapshot.js';
import { parseTasks } from './lib/tasks.js';
import { clean, opaque } from './lib/text.js';

const SKIPPED = /\bskip:\s*\S/i; // pstack settles a step it does not do with `skip: <reason>`

/** The checklist files of a folder, as paths relative to it. */
async function lists(path, signal, unread) {
  const audit = await orElse(signal, () => files(join(path, '.audit')), () => (unread(), []));
  return ['todo.md', ...audit.filter((name) => name.endsWith('.todo.md')).map((name) => join('.audit', name))];
}

/** The plan of one file: its title and steps. Null when the file is missing, outside the folder or has no step. */
async function readPlan(path, file) {
  const real = await realpath(join(path, file)).catch(() => null);
  const inside = real && relative(path, real);
  if (!real || inside.startsWith('..') || isAbsolute(inside)) return null;
  const text = await readText(real);
  const steps = parseTasks(text ?? '');
  if (!steps.length) return null;
  return { file, steps, title: clean(text.match(/^# (.+)$/m)?.[1]) ?? clean(basename(file).replace(/\.todo\.md$|\.md$/, '')) };
}

export function pstackAdapter() {
  const self = { id: 'pstack', label: 'pstack' };
  return {
    ...self,
    detect: async (ctx) => {
      for (const { path } of await places(ctx)) {
        for (const file of await lists(path, ctx.signal, () => {})) if (await orElse(ctx.signal, () => readPlan(path, file), () => null)) return true;
      }
      return false;
    },
    read: async (ctx) => {
      const out = { plans: [], tasks: [] };
      let skipped = 0;
      const unread = () => { skipped += 1; };
      for (const { path, place } of await places(ctx)) {
        for (const file of await lists(path, ctx.signal, unread)) {
          const plan = await orElse(ctx.signal, () => readPlan(path, file), () => (unread(), null));
          if (!plan) continue;
          // The same file in two worktrees is one plan: a step ticked in either counts.
          const planId = `pstack:${opaque(file, plan.title)}`;
          if (!out.plans.some((p) => p.id === planId)) out.plans.push({ id: planId, title: plan.title, place });
          for (const step of plan.steps) out.tasks.push({ id: `${planId}:${step.id}`, planId, title: clean(step.title), done: step.done || SKIPPED.test(step.title), place });
        }
      }
      return snapshot(self, ctx, skipped, out);
    },
  };
}
