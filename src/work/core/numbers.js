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
  const { width, before, after } = split(pattern);
  const fit = new RegExp(`^${before}([0-9]{${width}})${after}$`);
  return Math.max(0, ...files.map((file) => Number(fit.exec(file.split('/').at(-1))?.[1] ?? 0)));
}

/**
 * The reservations to add so that each item gets one number of each resource it needs, in item
 * order. An item that already holds a number keeps it: run twice, it adds nothing.
 * @param {{ project: string, resource: string, present: number, items: import('./types.js').ItemId[], reservations: Reservation[], now: number }} input
 * @returns {Reservation[]}
 */
export function reserve({ project, resource, present, items, reservations, now }) {
  const ours = reservations.filter((r) => r.project === project && r.resource === resource);
  const has = new Set(ours.filter((r) => r.state !== 'released').map((r) => r.item));
  // A released number is given again only when nothing higher is held or merged: the next
  // number is above the branch and above every number still in use.
  let last = Math.max(present, ...ours.filter((r) => r.state !== 'released').map((r) => r.number));
  const added = [];
  for (const item of items) {
    if (has.has(item)) continue;
    has.add(item);
    last += 1;
    added.push({ project, resource, number: last, item, state: 'held', at: now });
  }
  return added;
}

/**
 * The file name a number gives: pattern "NNNN_*.sql" and 15 give "0015_*.sql".
 * @param {string} pattern
 * @param {number} number
 * @returns {string}
 */
export function numberedName(pattern, number) {
  const { width, before, after } = split(pattern, false);
  return `${before}${String(number).padStart(width, '0')}${after}`;
}

/** A pattern as the text before its run of Ns, the width of the run, and the text after. `asRegExp`: the text as a source of a regular expression, `*` as any text. */
function split(pattern, asRegExp = true) {
  const at = pattern.search(/N+/);
  const width = pattern.match(/N+/)[0].length;
  const part = (text) => (asRegExp ? text.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') : text);
  return { width, before: part(pattern.slice(0, at)), after: part(pattern.slice(at + width)) };
}
