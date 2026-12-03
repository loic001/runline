// Numbered resources (part A, task 2.5): the next number above both the highest present on the
// integration branch and the highest reserved; a released number is not given again while a
// higher one is held. Pure.

/** @typedef {import('./types.js').Reservation} Reservation */

/**
 * The highest number present among file names, for a `name` pattern as "NNNN_*.sql"; 0 when none.
 * @param {string[]} files  names in the resource's folder on the integration branch
 * @param {string} pattern
 * @returns {number}
 */
export function highestPresent(files, pattern) {
  throw new Error('not built: 2.5');
}

/**
 * The reservations to add so that each item gets one number of each resource it needs, in item
 * order. An item that already holds a number keeps it: run twice, it adds nothing.
 * @param {{ project: string, resource: string, present: number, items: import('./types.js').ItemId[], reservations: Reservation[], now: number }} input
 * @returns {Reservation[]}
 */
export function reserve(input) {
  throw new Error('not built: 2.5');
}

/**
 * The file name a number gives: pattern "NNNN_*.sql" and 15 give "0015_*.sql".
 * @param {string} pattern
 * @param {number} number
 * @returns {string}
 */
export function numberedName(pattern, number) {
  throw new Error('not built: 2.5');
}
