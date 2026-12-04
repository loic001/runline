// The runner's side of the two task kinds of runline-runners (part Q): a script agent's commit,
// made by the runner, with the task ticked in it. Called from src/work/attempt.js.

/**
 * After a script agent ended 0: commits every change of the worktree with the task's title as
 * subject and the task's line ticked in that commit. Gives the new head, or null when the script
 * changed nothing (the attempt then fails `no-commit`). 4.1.
 * @param {{ tree: string, spec: import('./core/types.js').AttemptSpec, git: typeof import('./git.js').git }} input
 * @returns {Promise<string | null>}
 */
export async function commitScript({ tree, spec }) {
  throw new Error(`not built: 4.1 (commitScript ${spec?.id} in ${tree})`);
}
