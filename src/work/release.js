// The stage runner of one project (part E, tasks 5b.3, 5b.5), a worker of the coordinator
// process, which runs as its own user: deploy and check commands run here with an environment
// no attempt reads. One run at a time per stage; a failed check goes back to the last passed
// commit and stops promotions; a failed way back marks the stage broken. Stage branches
// `env/<stage>` move forward only, except by the recorded way back.

/**
 * @typedef {object} StageRunnerDeps
 * @property {import('./core/types.js').Clock} clock
 * @property {import('./core/types.js').State} state
 * @property {string} project
 * @property {string} folder      the coordinator's clone of the project
 * @property {Record<string, string>} env   the release environment, never an attempt's
 * @property {typeof import('./git.js').git} [git]
 * @property {(command: string, cwd: string, env: Record<string, string>) => Promise<{ code: number, output: string }>} [shell]
 */

/**
 * @param {StageRunnerDeps} deps
 * @returns {{ step: (now: number) => Promise<void> }}
 */
export function createStageRunner(deps) {
  throw new Error('not built: 5b.3');
}

/**
 * Moves `env/<stage>` to `commit` on the remote, forward only (the commit must contain the
 * branch's head), unless `back` names the recorded way back. 5b.5.
 * @param {{ folder: string, stage: string, commit: string, back: boolean, git?: typeof import('./git.js').git }} input
 * @returns {Promise<{ moved: boolean, why: string }>}
 */
export async function moveStageBranch(input) {
  throw new Error('not built: 5b.5');
}
