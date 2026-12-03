// Merge order and merge refusals (part D, tasks 5.1, 5.2). Pure.

/** @typedef {import('./types.js').Attempt} Attempt */
/** @typedef {import('./types.js').Merge} Merge */

/**
 * The next merge of one project, or null: one at a time (none while a merge of the project is
 * `merging`), the lowest rank first among items whose nextRun says merge, an item waits while a
 * folder it touched is owned by an item still running. Only the attempt of the live lease
 * merges: a `requeued` or superseded attempt never does.
 * @param {{ project: string, merges: Merge[], ready: { item: import('./types.js').Item, attempt: Attempt, touched: string[] }[], running: import('./types.js').Item[] }} view
 * @returns {{ item: string, attempt: string } | null}
 */
export function nextMerge(view) {
  throw new Error('not built: 5.1');
}

/**
 * Why a branch may not be merged, every reason found, [] when none: not the live attempt, a
 * number used by another, a secret the project's checks found, a protected file changed, a push
 * of main, dev or the integration branch from an attempt.
 * @param {{ attempt: Attempt, live: boolean, changed: string[], protect: string[], numbers: { resource: string, number: number, usedBy: string | null }[], secrets: string[], pushedTo: string[], integration: string }} facts
 * @returns {{ rule: string, file: string | null }[]}
 */
export function refusals(facts) {
  throw new Error('not built: 5.2');
}
