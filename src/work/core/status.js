// status.json (task 6.1, not given to a builder yet): what the page reads of the work, written
// by the coordinator every 15 s by rename, schema versioned. Pure: the state's rows in, the
// file's value out. Its fields go in docs/contract.md with 6.1.

export const STATUS_SCHEMA = 1;

/**
 * @typedef {object} WorkStatus
 * @property {1} schema
 * @property {'work-status'} kind
 * @property {number} at
 * @property {{ machine: string, pid: number, startedAt: number }} coordinator
 * @property {{ name: string, slots: number, running: number, headroom: number, pace: import('./types.js').Pace, drained: string | null, lastSyncAt: number | null }[]} machines
 * @property {{ id: string, state: string, wait: import('./types.js').ItemWait | null, machine: string | null, attempt: string | null, failures: number }[]} items
 * @property {import('./types.js').PersonWait[]} persons
 * @property {import('./types.js').RefusedChange[]} refused
 * @property {{ project: string, stage: string, state: string, live: string | null }[]} stages
 * @property {{ account: string, day: number, week: number, month: number, pace: import('./types.js').Pace }[]} usage
 */

/**
 * @param {{ now: number, coordinator: WorkStatus['coordinator'], machines: object[], attempts: object[], queues: object[], controls: object[], stageRuns: object[], usage: object[] }} rows
 * @returns {WorkStatus}
 */
export function statusOf(rows) {
  throw new Error('not built: 6.1');
}
