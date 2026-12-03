// Usage as a resource (part C, tasks 4.8 to 4.10). Pure. The stream's fields are provisional
// until task 4.1 records them on a real run; this file is the only one that knows them.

/** @typedef {import('./types.js').UsageSample} UsageSample */
/** @typedef {import('./types.js').Pace} Pace */

export const PACE = Object.freeze({ half: 80, none: 90 });

/**
 * One line of the agent's stream-json output: a usage sample, or null when it says nothing of
 * usage. Unknown fields give a sample with nulls, never a throw.
 * @param {string} line
 * @param {{ attempt: string, at: number }} where
 * @returns {UsageSample | null}
 */
export function readStreamLine(line, where) {
  throw new Error('not built: 4.8');
}

/**
 * Sums per account and per machine, for the day, the week and the month that hold `now` (UTC).
 * @param {(UsageSample & { machine: string })[]} samples
 * @param {number} now
 * @returns {{ account: string, machine: string, day: number, week: number, month: number }[]}  in USD where cost is known, else tokens
 */
export function totals(samples, now) {
  throw new Error('not built: 4.8');
}

/**
 * The pace of one account: half from 80 percent of a reported window, none from 90, paused at a
 * limit until its reset, the same steps on an api-key's monthly cap; unread when samples carry
 * no window and no limit was seen. 4.9.
 * @param {{ samples: UsageSample[], account: { label: string, kind: 'subscription' | 'api-key', monthlyCapUsd: number | null }, now: number }} input
 * @returns {Pace}
 */
export function pace(input) {
  throw new Error('not built: 4.9');
}

/**
 * Machines whose attempts report an account other than the one fleet.yaml declares: each is
 * drained with the reason, no account changed. 4.10.
 * @param {{ machine: string, declared: string | null, seen: (string | null)[] }[]} machines
 * @returns {{ machine: string, why: string }[]}
 */
export function wrongAccounts(machines) {
  throw new Error('not built: 4.10');
}
