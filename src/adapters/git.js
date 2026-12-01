// The last commits of every branch, and what is not committed in each worktree.

import { git } from './lib/run.js';
import { places } from './lib/places.js';
import { inTurns, snapshot } from './lib/snapshot.js';
import { clean, opaque } from './lib/text.js';

const COMMITS = 40;

/** `most`: worktrees looked at, the last committed first. A hundred would take seconds. */
export function gitAdapter({ most = 20 } = {}) {
  const self = { id: 'git', label: 'Git' };
  const asked = (ctx, path, args, env) => git(path, args, { signal: ctx.signal, env });

  /**
   * To compare a file, git would start the filter programs of the repository, and
   * some write. Given in the environment: a name may hold what `-c` cannot.
   */
  async function withoutFilters(ctx, path) {
    const out = await asked(ctx, path, ['config', '--list', '--name-only', '-z']);
    const drivers = new Set(out.split('\0').map((name) => name.match(/^(filter\.[^]*)\.[^.]*$/)?.[1]).filter(Boolean));
    const set = [...drivers].flatMap((name) => [[`${name}.clean`, ''], [`${name}.process`, ''], [`${name}.required`, 'false']]);
    return Object.fromEntries([['GIT_CONFIG_COUNT', String(set.length)], ...set.flatMap(([key, value], i) => [[`GIT_CONFIG_KEY_${i}`, key], [`GIT_CONFIG_VALUE_${i}`, value]])]);
  }

  async function log(ctx, args) {
    const out = await asked(ctx, ctx.root, ['log', '--no-show-signature', '--format=%H%x00%ct%x00%s', ...args, '--']);
    return out.split('\n').filter(Boolean).map((line) => {
      const [hash, seconds, title] = line.split('\0');
      return { hash, at: Number(seconds) * 1000, title: clean(title) ?? 'No title' };
    });
  }

  async function changes(ctx, path) {
    try {
      const out = await asked(ctx, path, ['status', '--porcelain=v1', '-z', '--renames', '--ignore-submodules=all'], await withoutFilters(ctx, path));
      const records = out.split('\0').filter(Boolean);
      // A rename is followed by a record with its old name.
      let count = 0;
      for (let i = 0; i < records.length; i += /^(?:[RC].|.[RC]) /.test(records[i]) ? 2 : 1) count += 1;
      return count;
    } catch {
      ctx.signal?.throwIfAborted();
      return null;
    }
  }

  return {
    ...self,
    detect: async (ctx) => {
      try {
        return (await asked(ctx, ctx.root, ['rev-parse', '--is-inside-work-tree']))?.trim() === 'true';
      } catch {
        return false;
      }
    },
    read: async (ctx) => {
      const all = (await places(ctx)).filter((p) => /[1-9a-f]/.test(p.head ?? ''));
      if (!all.length) return snapshot(self, ctx, 0, { events: [] });
      const commits = await log(ctx, ['--branches', `--max-count=${COMMITS}`]);
      const times = new Map((await log(ctx, ['--no-walk', ...new Set(all.map((t) => t.head))])).map((c) => [c.hash, c.at]));
      const [here, ...others] = all;
      const trees = [here, ...others.sort((a, b) => times.get(b.head) - times.get(a.head)).slice(0, most - 1)];
      const counts = await inTurns(trees, (t) => changes(ctx, t.path));
      const worktrees = trees.map(({ path, place, head }, i) => {
        const n = counts[i];
        const what = n === null ? 'changes not readable' : n === 0 ? 'nothing to commit' : `${n} ${n === 1 ? 'change' : 'changes'} not committed`;
        return { id: `git:tree-${opaque(path)}`, kind: 'worktree', title: `${clean(place, 200)}: ${what}`, at: times.get(head) };
      });
      return snapshot(self, ctx, counts.filter((n) => n === null).length, {
        events: [...commits.map((c) => ({ id: `git:${c.hash}`, kind: 'commit', title: c.title, at: c.at })), ...worktrees],
      });
    },
  };
}
