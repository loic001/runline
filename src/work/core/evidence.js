// What was run to prove a task (runline-runners, part Q): one Evidence record per test and check
// command the runner or the merger ran, the `Tested:` trailers of a merge commit, and the proof of
// a research attempt. Pure.

/** @typedef {import('./types.js').Evidence} Evidence */

/** The lines of a command's output an Evidence record keeps, and its most characters. */
export const TAIL_LINES = 20;
export const TAIL_BYTES = 2048;

/** Where a research task writes its answer. */
export const researchPath = (change, task) => `openspec/changes/${change}/research/${task}.md`;

/**
 * One record of a command that ran: its last TAIL_LINES lines, redacted by the caller, cut to
 * TAIL_BYTES. 5.1.
 * @param {{ command: string, code: number, ms: number, head: string, tree: string | null, output: string }} ran
 * @returns {Evidence}
 */
export function evidenceOf(ran) {
  throw new Error(`not built: 5.1 (evidenceOf ${ran?.command})`);
}

/**
 * The trailers of a merge commit, one per record, as `Tested: npm test -w db, exit 0, 41s`. 5.2.
 * @param {Evidence[]} records
 * @returns {string[]}
 */
export function trailersOf(records) {
  throw new Error(`not built: 5.2 (trailersOf ${records?.length})`);
}

/**
 * The records a merge commit's message carries back, without their lines (`tail: ''`, `head` the
 * merge commit, `tree` null). 5.2.
 * @param {string} message
 * @param {string} commit
 * @returns {Evidence[]}
 */
export function readTrailers(message, commit) {
  throw new Error(`not built: 5.2 (readTrailers ${commit})`);
}

/**
 * The verdict on a research attempt from what its branch changed: done only when its document is
 * new and not empty, its task is ticked (its task list changed by that tick only), and no other
 * file changed; else `research-scope` with the other files, `not-ticked`, or `no-commit` for a
 * document that is missing, empty, or was there before. 4.2.
 * @param {{ path: string, changed: string[], added: boolean, empty: boolean, ticked: boolean, tasksFile: string }} facts
 * @returns {import('./types.js').FailReason | null}
 */
export function researchProof({ path, changed, added, empty, ticked, tasksFile }) {
  const others = changed.filter((file) => file !== path && file !== tasksFile);
  if (others.length) return { kind: 'research-scope', files: others };
  if (!ticked) return { kind: 'not-ticked' };
  if (!added || empty) return { kind: 'no-commit' };
  return null;
}
