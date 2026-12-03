// What one attempt is told and what it proved (part C, tasks 4.2 to 4.5). Pure.

/** @typedef {import('./types.js').Attempt} Attempt */
/** @typedef {import('./types.js').AttemptSpec} AttemptSpec */

/**
 * The instructions file. It begins with these lines, which a scripted agent may read:
 *   project: atlas
 *   change: billing
 *   task: 2.2
 *   kind: work
 *   folders: packages/db, apps/api/src/billing
 *   numbers: migrations 0015 (0015_*.sql)
 * then a blank line, the task, what counts as done, and the project's rules word for word. 4.2.
 * @param {AttemptSpec} spec
 * @returns {string}
 */
export function instructions(spec) {
  throw new Error('not built: 4.2');
}

/**
 * A copy of the environment without the names removeEnv lists (`PAYMENT_*` takes all that begin
 * so), with RUNLINE_ATTEMPT set. 4.2.
 * @param {Record<string, string>} env
 * @param {string[]} removeEnv
 * @param {string} attempt
 * @returns {Record<string, string>}
 */
export function attemptEnv(env, removeEnv, attempt) {
  throw new Error('not built: 4.2');
}

/**
 * The verdict of a work or fix attempt, from facts the runner read itself. 4.3.
 * @param {{ timedOut: boolean, exitCode: number | null, newCommit: boolean, ticked: boolean, testsRan: boolean, testsGreen: boolean, testsOutput: string, checksGreen: boolean, checksOutput: string, head: string | null, pushed: boolean }} facts
 * @returns {{ state: 'done', head: string } | { state: 'failed', reason: import('./types.js').FailReason }}
 */
export function verdict(facts) {
  throw new Error('not built: 4.3');
}

/**
 * What an item needs next, from its attempts and its last control. The attempt policy, in one
 * place: work, then review; findings, then one fix and a second review; findings again count a
 * failure; `attempts` failures (after the last retry) stop the item; a requeue counts nothing;
 * a clean review sends it to the merge. 4.4, 4.5.
 * @param {{ attempts: Attempt[], control: import('./types.js').Control | null, allowed: number }} input
 * @returns {{ kind: 'run', run: import('./types.js').AttemptKind, n: number, from: string | null }
 *   | { kind: 'wait' }
 *   | { kind: 'merge', attempt: string }
 *   | { kind: 'stopped', reason: string }}
 *   from null: the item's start commit, the integration head
 */
export function nextRun(input) {
  throw new Error('not built: 4.4');
}

/**
 * The spec the coordinator orders, from an item, the run nextRun asked for, the project and the
 * numbers reserved for the item. 4.2.
 * @param {{ item: import('./types.js').Item, run: { run: import('./types.js').AttemptKind, n: number, from: string }, project: import('../project.js').ProjectSnapshot, numbers: AttemptSpec['numbers'], account: string | null }} input
 * @returns {AttemptSpec}
 */
export function specOf(input) {
  throw new Error('not built: 4.2');
}
