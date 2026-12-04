// The runner's side of the two task kinds of runline-runners (part Q): a script agent's commit,
// made by the runner, with the task ticked in it. Called from src/work/attempt.js.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { git as nodeGit } from './git.js';

const IDENTITY = { GIT_AUTHOR_NAME: 'runline', GIT_AUTHOR_EMAIL: 'runline@localhost', GIT_COMMITTER_NAME: 'runline', GIT_COMMITTER_EMAIL: 'runline@localhost' };

/** `tasksMd` with the open line of `task` ticked, its words and tags kept; unchanged when the line is not open. */
export function tickTask(tasksMd, task) {
  const line = new RegExp(`^(\\s*- )\\[ \\]( ${task.replaceAll('.', '\\.')}(?:\\s|$))`, 'm');
  return tasksMd.replace(line, '$1[x]$2');
}

/**
 * After a script agent ended 0: commits every change of the worktree with the task's title as
 * subject and the task's line ticked in that commit. Gives the new head, or null when the script
 * changed nothing (the attempt then fails `no-commit`). 4.1.
 * @param {{ tree: string, spec: import('./core/types.js').AttemptSpec, git?: typeof import('./git.js').git }} input
 * @returns {Promise<string | null>}
 */
export async function commitScript({ tree, spec, git = nodeGit }) {
  const must = async (...args) => {
    const got = await git(tree, args, { env: IDENTITY });
    if (got.code !== 0) throw new Error(`git ${args[0]} after the script: ${got.err.trim() || got.out.trim()}`);
    return got.out.trim();
  };
  if ((await must('status', '--porcelain', '--untracked-files=all')) === '') return null;
  const tasks = join(tree, 'openspec/changes', spec.change, 'tasks.md');
  const before = await readFile(tasks, 'utf8').catch(() => null);
  if (before !== null) await writeFile(tasks, tickTask(before, spec.task));
  await must('add', '-A');
  await must('-c', 'commit.gpgsign=false', 'commit', '-q', '--no-verify', '-m', spec.title);
  return must('rev-parse', 'HEAD');
}
