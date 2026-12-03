// Placement (part B, tasks 3.4 to 3.6): headroom per machine, which ready item goes where,
// drains, and leases derived from each machine's last sync. Pure.

/** @typedef {import('./types.js').MachineRow} MachineRow */
/** @typedef {import('./types.js').Placement} Placement */

/** Measured on a 32-thread machine with 19 attempts, 2026-12-02: the defaults until measured here. */
export const PER_ATTEMPT = Object.freeze({ load: 1.8, memory: 1e9 });

/**
 * How many more attempts a machine can take: the smallest of its free slots (halved, or zero,
 * by its account's pace), its load room over load per attempt, its memory room over memory per
 * attempt. 0 when it cannot be told, or the machine is drained, away, lost, or has no slots. The page's
 * next machine reads the same function (src/core/machines.js), so both pick the same. 3.4.
 * @param {{ slots: number, running: number, limits: { load?: number, freeMemory?: number } | null, metrics: object | null, measured: MachineRow['measured'], pace: import('./types.js').Pace, drained: boolean, away: boolean, reachable: boolean }} machine
 * @returns {number}
 */
export function headroom(machine) {
  throw new Error('not built: 3.4');
}

/**
 * The lease of an attempt: renewed by its machine's sync. After a coordinator restart, a lease
 * runs from the restart, so a coordinator that was down loses no machine for it. 3.6.
 * @param {MachineRow} machine
 * @param {import('./types.js').Attempt} attempt
 * @param {number} startedAt  when this coordinator started
 * @returns {import('./types.js').Lease}
 */
export function leaseOf(machine, attempt, startedAt) {
  throw new Error('not built: 3.6');
}

/**
 * What to do at one tick. Ready runs in queue order go to the machine with the most headroom,
 * ties to the coordinator's machine, then by name; two runs whose folders overlap never start
 * in the same tick (core/queue.js foldersOverlap). Lost leases, a memory floor (the youngest
 * stops), a person's drain, a paused account and a second account give stops. 3.4 to 3.6.
 * @param {{
 *   now: number, startedAt: number, coordinator: string,
 *   machines: { row: MachineRow, slots: number, limits: object | null, account: string | null, pace: import('./types.js').Pace }[],
 *   live: import('./types.js').Attempt[],
 *   runs: { spec: import('./types.js').AttemptSpec, folders: string[] }[],
 * }} view  `runs`: what core/attempts.js nextRun asks for, in queue order, specs built
 * @returns {Placement[]}
 */
export function place(view) {
  throw new Error('not built: 3.4');
}
