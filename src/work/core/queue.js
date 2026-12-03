// The queue (part A): items from the open tasks of the changes a project lists, the tasks that
// wait for a person, the order between items, and the folders each owns.
// Pure: a snapshot of the project in, a Queue out. Built by tasks 2.1 to 2.4.

/** @typedef {import('./types.js').Task} Task */
/** @typedef {import('./types.js').Item} Item */
/** @typedef {import('./types.js').ItemId} ItemId */
/** @typedef {import('./types.js').Queue} Queue */

/**
 * What the queue is built from, read by src/work/project.js from the integration branch.
 * `tasks`: by listed change, the text of its tasks.md, or null when the change is archived or
 * has no tasks.md. `active`: items with a live attempt or a finished one waiting to merge, so
 * their folders are busy.
 * @typedef {object} QueueInput
 * @property {object} work   the value readWork gives (src/work/core/work-file.js)
 * @property {Record<string, string | null>} tasks
 * @property {ItemId[]} active
 */

/**
 * The tasks of one tasks.md, with their group and heading. 2.1.
 * @param {string} text
 * @param {string} change
 * @returns {Task[]}
 */
export function readTasks(text, change) {
  throw new Error('not built: 2.1');
}

/**
 * Why a task waits for a person, or null: a heading ending "(a person)", a person of `people`
 * who acts, a block the project marks. Reuses `waitsFor` of src/core/eta.js where it fits. 2.2.
 * @param {Task} task
 * @param {string[]} people
 * @returns {string | null}
 */
export function personReason(task, people) {
  throw new Error('not built: 2.2');
}

/**
 * The queue of one project. Same input, same output; the input is not changed. 2.1 to 2.4.
 * @param {QueueInput} input
 * @returns {Queue}
 */
export function buildQueue(input) {
  throw new Error('not built: 2.1');
}

/**
 * The first folder two lists of owned folders share, or null. A folder holds what is below it:
 * `packages/db` and `packages/db/migrations` overlap. Used by placement within one tick. 2.4.
 * @param {string[]} a
 * @param {string[]} b
 * @returns {string | null}
 */
export function foldersOverlap(a, b) {
  throw new Error('not built: 2.4');
}
