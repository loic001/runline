// Placement (part B, tasks 3.4 to 3.6): headroom per machine, which ready run goes where,
// drains, and leases derived from each machine's last sync. Pure. The page's next machine
// (src/core/machines.js) reads the same limits, headroom and order, so both pick the same.

import { LEASE_MS, parseAttemptId } from './types.js';
import { foldersOverlap } from './queue.js';

/** @typedef {import('./types.js').MachineRow} MachineRow */
/** @typedef {import('./types.js').Placement} Placement */

/** Measured on a 32-thread machine with 19 attempts, 2026-12-02: the defaults until measured here. */
export const PER_ATTEMPT = Object.freeze({ load: 1.8, memory: 1e9 });

/**
 * A machine is saturated from the first of these that holds, busy from the first of the second
 * list. The load is the one of the last minute, by core. A limit of fleet.yaml replaces the
 * saturated load, free memory and free disk of its machine.
 */
export const LIMITS = {
  saturated: { loadPerCore: 1.5, ramFree: 0.10, diskFree: 0.05, pressure: 'critical' },
  busy: { loadPerCore: 0.8, ramFree: 0.25, diskFree: 0.10, pressure: 'warn' },
};
export const PRESSURES = ['normal', 'warn', 'critical'];

/** Load of the last minute by core, or null. */
export const loadPerCore = (m) => (m?.load && m.cores ? m.load[0] / m.cores : null);
/** The part of the RAM that is available, 0 to 1, or null. */
export const ramFree = (m) => (m?.ram?.total ? m.ram.available / m.ram.total : null);
export const diskFree = (m) => (m?.disk?.total ? m.disk.available / m.disk.total : null);
const pressure = (m) => m?.ram?.pressure ?? null;

/** Each measure of LIMITS: its name, how it is read, and when a value is beyond the limit. */
const MEASURES = [
  ['loadPerCore', loadPerCore, (v, limit) => v > limit],
  ['ramFree', ramFree, (v, limit) => v < limit],
  ['pressure', pressure, (v, limit) => PRESSURES.indexOf(v) >= PRESSURES.indexOf(limit)],
  ['diskFree', diskFree, (v, limit) => v < limit],
];

/** The names of the measures of `metrics` beyond the limits of `level`, in the order of MEASURES. */
export const overLimits = (metrics, level) => MEASURES.flatMap(([name, of, beyond]) => {
  const v = of(metrics);
  return v !== null && beyond(v, LIMITS[level][name]) ? [name] : [];
});

/**
 * Room left, 0 to 1: the scarcer of the processor and the memory, each measured up to its
 * saturation. Null when it cannot be told. What the page shows of a machine; placement counts
 * attempts with `headroom`.
 */
export function roomShare(metrics) {
  const load = loadPerCore(metrics);
  const ram = ramFree(metrics);
  if (load === null || ram === null) return null;
  const cpuRoom = 1 - load / LIMITS.saturated.loadPerCore;
  const ramRoom = (ram - LIMITS.saturated.ramFree) / (1 - LIMITS.saturated.ramFree);
  return Math.max(0, Math.min(1, cpuRoom, ramRoom));
}

const PACED_SLOTS = { free: (slots) => slots, unread: (slots) => slots, half: (slots) => Math.floor(slots / 2), none: () => 0, paused: () => 0 };

/** The free memory under which a machine takes nothing and stops its youngest attempt. */
const memoryFloor = (metrics, limits) => limits?.freeMemory ?? metrics.ram.total * LIMITS.saturated.ramFree;

/**
 * How many more attempts a machine can take: the smallest of its free slots (halved, or zero,
 * by its account's pace), its load room over load per attempt, its memory room over memory per
 * attempt. 0 when it cannot be told, or the machine is drained, away, lost, or has no slots. The page's
 * next machine reads the same function (src/core/machines.js), so both pick the same. 3.4.
 * @param {{ slots: number, running: number, limits: { load?: number | null, freeMemory?: number | null, freeDisk?: number | null } | null, metrics: object | null, measured: MachineRow['measured'], pace: import('./types.js').Pace, drained: boolean, away: boolean, reachable: boolean }} machine
 * @returns {number}
 */
export function headroom({ slots, running, limits, metrics, measured, pace, drained, away, reachable }) {
  if (!reachable || drained || away || !(slots > 0)) return 0;
  if (loadPerCore(metrics) === null || ramFree(metrics) === null) return 0;
  if (pressure(metrics) === LIMITS.saturated.pressure) return 0;
  const disk = diskFree(metrics);
  if (disk !== null && disk < (limits?.freeDisk ?? LIMITS.saturated.diskFree)) return 0;
  const bySlots = (PACED_SLOTS[pace?.kind] ?? PACED_SLOTS.none)(slots) - running;
  const maxLoad = limits?.load ?? metrics.cores * LIMITS.saturated.loadPerCore;
  const byLoad = Math.floor((maxLoad - metrics.load[0]) / (measured?.loadPerAttempt ?? PER_ATTEMPT.load));
  const byMemory = Math.floor((metrics.ram.available - memoryFloor(metrics, limits)) / (measured?.memoryPerAttempt ?? PER_ATTEMPT.memory));
  return Math.max(0, Math.min(bySlots, byLoad, byMemory));
}

/**
 * The order in which machines take work: not busy before busy, then the most headroom, then the
 * coordinator's machine, then by name. The page gives no coordinator.
 * @param {string | null} coordinator
 * @returns {(a: { name: string, busy: boolean, room: number }, b: { name: string, busy: boolean, room: number }) => number}
 */
export const byRoom = (coordinator) => (a, b) => Number(a.busy) - Number(b.busy)
  || b.room - a.room
  || Number(b.name === coordinator) - Number(a.name === coordinator)
  || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

/** Whether a machine's readings place it among the busy ones. */
export const isBusy = (metrics) => overLimits(metrics, 'busy').length > 0;

const renewedAt = (machine, startedAt) => Math.max(machine.lastSyncAt ?? startedAt, startedAt);

/**
 * The lease of an attempt: renewed by its machine's sync. After a coordinator restart, a lease
 * runs from the restart, so a coordinator that was down loses no machine for it. 3.6.
 * @param {MachineRow} machine
 * @param {import('./types.js').Attempt} attempt
 * @param {number} startedAt  when this coordinator started
 * @returns {import('./types.js').Lease}
 */
export function leaseOf(machine, attempt, startedAt) {
  const at = renewedAt(machine, startedAt);
  return { attempt: attempt.id, machine: machine.name, renewedAt: at, expiresAt: at + LEASE_MS };
}

const age = (attempt) => attempt.life.startedAt ?? attempt.orderedAt ?? 0;

/**
 * What to do at one tick. Ready runs in queue order go to the machine with the most headroom
 * (byRoom); two runs whose folders overlap never start in the same tick. A lost lease stops
 * every attempt of its machine (`lost`), a paused account every attempt of its machines
 * (`usage`), and a machine under its memory floor its youngest attempt (`drain`), one for each
 * reading: `row.running`, the attempts its last report ran, tells which stops are already made.
 * A person's drain stops nothing; the machine takes nothing new. 3.4 to 3.6.
 * @param {{
 *   now: number, startedAt: number, coordinator: string,
 *   machines: { row: MachineRow & { running?: number }, slots: number, limits: object | null, account: string | null, pace: import('./types.js').Pace }[],
 *   live: import('./types.js').Attempt[],
 *   runs: { spec: import('./types.js').AttemptSpec, folders: string[] }[],
 * }} view  `runs`: what core/attempts.js nextRun asks for, in queue order, specs built
 * @param {{ overlap?: (a: string[], b: string[]) => string | null }} [parts]
 * @returns {Placement[]}
 */
export function place(view, { overlap = foldersOverlap } = {}) {
  const { now, startedAt, coordinator, machines, live, runs } = view;
  const out = [];
  const stopped = new Set();
  const stop = (attempt, why) => {
    if (stopped.has(attempt.id)) return;
    stopped.add(attempt.id);
    out.push({ kind: 'stop', attempt: attempt.id, why });
  };
  const known = new Set(machines.map((m) => m.row.name));
  for (const attempt of live) if (!known.has(attempt.machine)) stop(attempt, 'lost');

  const rooms = [];
  for (const { row, slots, limits, pace } of machines) {
    const mine = live.filter((a) => a.machine === row.name);
    if (now > renewedAt(row, startedAt) + LEASE_MS) {
      for (const attempt of mine) stop(attempt, 'lost');
      continue;
    }
    if (pace.kind === 'paused') for (const attempt of mine) stop(attempt, 'usage');
    else if (ramFree(row.metrics) !== null && row.metrics.ram.available < memoryFloor(row.metrics, limits)) {
      const keep = (row.running ?? mine.length) - 1;
      const youngest = mine.toSorted((a, b) => age(b) - age(a));
      youngest.slice(0, Math.max(0, mine.length - keep)).forEach((attempt) => stop(attempt, 'drain'));
    }
    const running = mine.filter((a) => !stopped.has(a.id)).length;
    const room = headroom({ slots, running, limits, metrics: row.metrics, measured: row.measured, pace, drained: Boolean(row.drained), away: Boolean(row.away), reachable: true });
    rooms.push({ name: row.name, busy: isBusy(row.metrics), room });
  }

  const busyItems = new Set(live.filter((a) => !stopped.has(a.id)).map((a) => a.item));
  const startedFolders = [];
  for (const { spec, folders } of runs) {
    const item = parseAttemptId(spec.id)?.item;
    if (!item || busyItems.has(item)) continue;
    if (folders.length && startedFolders.some((other) => overlap(folders, other) !== null)) continue;
    const best = rooms.filter((r) => r.room > 0).sort(byRoom(coordinator))[0];
    if (!best) break;
    out.push({ kind: 'start', spec, machine: best.name });
    best.room -= 1;
    busyItems.add(item);
    if (folders.length) startedFolders.push(folders);
  }
  return out;
}
