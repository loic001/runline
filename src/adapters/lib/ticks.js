// When the box of each task was ticked: the author time of the commit that added
// its `[x]` line, read from one `git log -p` over the tasks.md of OpenSpec. It is
// what `git log -S'- [x] <id>'` gives task by task, in one command.

import { git } from './run.js';

const LINE = /^\s*(?:[-*+]|\d+[.)])\s+\[(.)\]\s*(\S.*)$/;
const FILE = /openspec\/changes\/(?:archive\/\d{4}-\d{2}-\d{2}-)?([^/]+)\/tasks\.md$/;

/** The key of a task: its change and its words. A number alone may be reused under other words. */
export const tickKey = (change, title) => `${change}\n${title.trim().replace(/\s+/g, ' ')}`;

/**
 * `{ ticks: Map(key -> ms), skipped }` from the text of `git log --format=%x00%H%x00%at -p -U0`,
 * oldest commit first. A tick taken back later is forgotten; ticked again, it takes the new time.
 * The same tick added again without being taken back (another branch, a squash merge) keeps
 * its first time: the later commit only carries it.
 */
export function parseTicks(text) {
  const ticks = new Map();
  let skipped = 0;
  let commit = null;
  let change = null;
  const close = () => {
    if (!commit) return;
    for (const key of commit.removed) if (!commit.added.has(key)) ticks.delete(key);
    for (const key of commit.added) if (!ticks.has(key)) ticks.set(key, commit.at);
    commit = null;
  };
  for (const line of text.split('\n')) {
    if (line.startsWith('\0')) {
      close();
      const at = Number(line.split('\0')[2]) * 1000;
      if (Number.isFinite(at) && at > 0) commit = { at, added: new Set(), removed: new Set() };
      else skipped += 1;
      change = null;
    } else if (line.startsWith('+++ ') || line.startsWith('--- ')) {
      if (line.startsWith('+++ ')) change = line.slice(4).match(FILE)?.[1] ?? null;
    } else if (commit && change && (line[0] === '+' || line[0] === '-')) {
      const [, tick, title] = line.slice(1).match(LINE) ?? [];
      if (title && /x/i.test(tick)) commit[line[0] === '+' ? 'added' : 'removed'].add(tickKey(change, title));
    }
  }
  close();
  return { ticks, skipped };
}

/** The ticks of every branch, for the tasks.md below `root`. Null when git is not there. */
export async function readTicks({ root, signal }) {
  const out = await git(root, [
    'log', '--branches', '--no-merges', '-M', '--reverse', '--no-color', '--no-ext-diff', '--no-textconv', '--no-show-signature',
    '--format=%x00%H%x00%at', '-p', '-U0', '--', 'openspec/changes',
  ], { signal });
  return out === null ? null : parseTicks(out);
}
