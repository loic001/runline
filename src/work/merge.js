// The merger of one project (part D, task 5.1), a worker of the coordinator process: in the
// coordinator's clone, merge the next finished attempt into the integration branch, run the full
// suite and a review agent, push only when both pass; on red, undo, push nothing, fail the
// attempt with the output. A step after a crash finds a half merge by its state row and the
// clone, and undoes it before anything else.

/**
 * @typedef {object} MergerDeps
 * @property {import('./core/types.js').Clock} clock
 * @property {import('./core/types.js').State} state
 * @property {string} project
 * @property {string} folder     the coordinator's clone of the project
 * @property {typeof import('./git.js').git} [git]
 * @property {(spec: import('./core/types.js').AttemptSpec, cwd: string) => Promise<{ findings: string[] }>} review  runs a review agent here (part C's runner, used locally)
 * @property {(command: string, cwd: string) => Promise<{ code: number, output: string }>} [shell]
 */

/**
 * @param {MergerDeps} deps
 * @returns {{ step: (now: number) => Promise<void> }}
 */
export function createMerger(deps) {
  throw new Error('not built: 5.1');
}
