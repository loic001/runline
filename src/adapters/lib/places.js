import { realpath } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { git } from './run.js';

/**
 * The folder and the same folder in every other worktree of its repository:
 * `{ path, place, head }`, `place` being the branch or the folder's name.
 */
export async function places({ root, signal }) {
  const path = await realpath(root);
  const alone = [{ path, place: basename(path) }];
  let prefix;
  try {
    const out = await git(path, ['rev-parse', '--show-prefix'], { signal });
    if (out === null) return alone;
    prefix = out.trim();
  } catch {
    signal?.throwIfAborted();
    return alone;
  }
  const out = await git(path, ['worktree', 'list', '--porcelain'], { signal });
  const all = out.split('\n\n').flatMap((block) => {
    const fields = new Map(block.trim().split('\n').map((line) => [line.split(' ', 1)[0], line.slice(line.indexOf(' ') + 1)]));
    if (!fields.has('worktree') || fields.has('bare') || fields.has('prunable')) return [];
    const top = fields.get('worktree');
    return [{ path: join(top, prefix).replace(/\/$/, ''), place: fields.get('branch')?.replace('refs/heads/', '') ?? basename(top), head: fields.get('HEAD') }];
  });
  return [...all.filter((p) => p.path === path), ...all.filter((p) => p.path !== path)];
}
