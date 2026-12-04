// Placement (part B, tasks 3.4 to 3.6): headroom per machine, which ready run goes where,
// drains, and leases derived from each machine's last sync. Pure. The page's next machine
// (src/core/machines.js) reads the same limits, headroom and order, so both pick the same.

import { LEASE_MS, parseAttemptId } from './types.js';
import { foldersOverlap } from './queue.js';
import { PROTOCOL } from './protocol.js';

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

/**
 * A machine's limits as fleet.yaml's reader gives them (`16GB`, `20%`), in the units headroom
 * reads: bytes of memory, a share of the disk from 0 to 1. Null where none is written.
 * @param {{ load: number | null, freeMemory: { megabytes: number } | null, freeDisk: { percent: number } | null } | null | undefined} limits
 * @returns {{ load: number | null, freeMemory: number | null, freeDisk: number | null } | null}
 */
export const fleetLimits = (limits) => (limits ? {
  load: limits.load ?? null,
  freeMemory: limits.freeMemory ? limits.freeMemory.megabytes * 1024 * 1024 : null,
  freeDisk: limits.freeDisk ? limits.freeDisk.percent / 100 : null,
} : null);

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
 * How many reports of its machine may leave an ordered attempt unnamed before it is requeued
 * (`lost`, no failure): the machine refused its orders, or never took them. One report may cross
 * the orders on the way, so a few, not one.
 */
export const UNACKNOWLEDGED_SYNCS = 3;

/**
 * What to do at one tick. Ready runs, the longest chain behind first, then in queue order, go to the machine with the most headroom
 * (byRoom); two runs whose folders overlap never start in the same tick. A lost lease stops
 * every attempt of its machine (`lost`), a paused account every attempt of its machines
 * (`usage`), and a machine under its memory floor its youngest attempt (`drain`), one for each
 * reading: `row.running`, the attempts its last report ran, tells which stops are already made.
 * A person's drain stops nothing; the machine takes nothing new. 3.4 to 3.6.
 * @param {{
 *   now: number, startedAt: number, coordinator: string,
 *   machines: { row: MachineRow & { running?: number }, slots: number, limits: object | null, account: string | null, pace: import('./types.js').Pace }[],
 *   live: import('./types.js').Attempt[],
 *   runs: { spec: import('./types.js').AttemptSpec, folders: string[], behind?: number }[],
 * }} view  `runs`: what core/attempts.js nextRun asks for, in queue order, specs built; `behind`: the item's, the longest first
 * @param {{ overlap?: (a: string[], b: string[]) => string | null }} [parts]
 * @returns {Placement[]}
 */
export function place(view, { overlap = foldersOverlap } = {}) {
  const { coordinator, live, runs } = view;
  const { stops, rooms } = machineRooms(view);
  const out = stops.map(({ attempt, why }) => ({ kind: 'stop', attempt, why }));
  const stopped = new Set(stops.map((s) => s.attempt));
  const busyItems = new Set(live.filter((a) => !stopped.has(a.id)).map((a) => a.item));
  const startedFolders = [];
  for (const { spec, folders } of criticalFirst(runs)) {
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

/**
 * Runs by the longest chain of open tasks behind each, the given order (the queue's) kept for a
 * tie: the run with more behind it takes a slot, or a folder two runs want, first.
 * @template {{ behind?: number }} R
 * @param {R[]} runs
 * @returns {R[]}
 */
const criticalFirst = (runs) => runs.toSorted((a, b) => (b.behind ?? 0) - (a.behind ?? 0));

/**
 * The stops of a tick and the room of each machine after them, as `place` reads them: a lost
 * lease stops every attempt of its machine, a paused account every attempt of its machines, a
 * machine under its memory floor its youngest attempt. A lost machine has no room.
 * @param {Parameters<typeof place>[0]} view
 * @returns {{ stops: { attempt: string, why: import('./types.js').RequeueWhy }[], rooms: { name: string, busy: boolean, room: number, running: number, slots: number }[] }}
 */
function machineRooms({ now, startedAt, machines, live }) {
  const stops = [];
  const stopped = new Set();
  const stop = (attempt, why) => {
    if (stopped.has(attempt.id)) return;
    stopped.add(attempt.id);
    stops.push({ attempt: attempt.id, why });
  };
  const known = new Set(machines.map((m) => m.row.name));
  for (const attempt of live) if (!known.has(attempt.machine)) stop(attempt, 'lost');

  const rooms = [];
  for (const { row, slots, limits, pace } of machines) {
    const mine = live.filter((a) => a.machine === row.name);
    if (now > renewedAt(row, startedAt) + LEASE_MS) {
      for (const attempt of mine) stop(attempt, 'lost');
      rooms.push({ name: row.name, busy: true, room: 0, running: 0, slots });
      continue;
    }
    for (const attempt of mine) if (attempt.life.state === 'ordered' && (attempt.unnamed ?? 0) >= UNACKNOWLEDGED_SYNCS) stop(attempt, 'lost');
    if (pace.kind === 'paused') for (const attempt of mine) stop(attempt, 'usage');
    else if (ramFree(row.metrics) !== null && row.metrics.ram.available < memoryFloor(row.metrics, limits)) {
      const keep = (row.running ?? mine.length) - 1;
      const youngest = mine.toSorted((a, b) => age(b) - age(a));
      youngest.slice(0, Math.max(0, mine.length - keep)).forEach((attempt) => stop(attempt, 'drain'));
    }
    const running = mine.filter((a) => !stopped.has(a.id)).length;
    const room = headroom({ slots, running, limits, metrics: row.metrics, measured: row.measured, pace, drained: Boolean(row.drained), away: Boolean(row.away), reachable: true });
    rooms.push({ name: row.name, busy: isBusy(row.metrics), room, running, slots });
  }
  return { stops, rooms };
}

/**
 * Why each run of a tick that `place` did not start waits, for the record of the run (6b.2):
 * `owner` when a run started in the same tick owns one of its folders; else no machine had room
 * left, and the cause is what took the room: `usage` when the accounts' pace withheld room the
 * machines had, `machine` when slots were free but no machine could take work (lost, drained,
 * away, saturated), `slots` when every slot was taken.
 * @param {Parameters<typeof place>[0]} view  the view `place` was given
 * @param {Placement[]} placements  what `place` decided on it
 * @param {{ overlap?: (a: string[], b: string[]) => string | null }} [parts]
 * @returns {Map<string, 'slots' | 'machine' | 'usage' | 'owner'>}  item to cause, for each run not started
 */
export function whyNotStarted(view, placements, { overlap = foldersOverlap } = {}) {
  const started = new Set(placements.filter((p) => p.kind === 'start').map((p) => parseAttemptId(p.spec.id).item));
  const startedFolders = view.runs.filter((r) => started.has(parseAttemptId(r.spec.id).item) && r.folders.length).map((r) => r.folders);
  const total = (rooms) => rooms.reduce((sum, r) => sum + r.room, 0);
  const paced = total(machineRooms(view).rooms);
  const unpaced = total(machineRooms({ ...view, machines: view.machines.map((m) => ({ ...m, pace: { kind: 'free' } })) }).rooms);
  const freeSlots = machineRooms(view).rooms.reduce((sum, r) => sum + Math.max(0, r.slots - r.running), 0);
  const roomless = unpaced > Math.max(paced, started.size) ? 'usage' : freeSlots > started.size ? 'machine' : 'slots';
  const out = new Map();
  for (const { spec, folders } of view.runs) {
    const item = parseAttemptId(spec.id)?.item;
    if (!item || started.has(item)) continue;
    out.set(item, folders.length && startedFolders.some((other) => overlap(folders, other) !== null) ? 'owner' : roomless);
  }
  return out;
}

// ---------------------------------------------------------------- what the loop applies

const LIVE = new Set(['ordered', 'running']);
/** An attempt that still holds its machine. */
export const isLive = (attempt) => LIVE.has(attempt.life.state);

const lifeOf = (report) => {
  const { id: _, ...life } = report;
  return life;
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * An attempt row after what its machine reported of it, or null when nothing changes. A final
 * row (done, reviewed, failed, requeued) is never moved by a report: a machine that comes back
 * after its lease was lost cannot revive its attempt. An attempt the coordinator ordered may end
 * before a report saw it run: it moves through running, both moves of ATTEMPT_MOVES. `pushed`
 * keeps the last commit the machine pushed, so a resumed attempt starts there.
 * @param {import('./types.js').Attempt & { pushed?: string | null }} row
 * @param {import('./types.js').AttemptReport} report
 * @returns {(import('./types.js').Attempt & { pushed: string | null }) | null}
 */
export function attemptAfter(row, report) {
  if (!isLive(row)) return null;
  const pushed = report.head ?? row.pushed ?? null;
  const life = report.state === 'running' && row.life.state === 'running' ? { ...row.life, head: report.head ?? row.life.head } : lifeOf(report);
  const next = { ...row, life, pushed };
  return same(next, row) ? null : next;
}

/**
 * Whether a report names an attempt the coordinator does not hold that it may adopt after a
 * rebuild: the newest attempt branch of its item, which no row of the item has passed, still
 * running or done. Any other unknown attempt is told to stop.
 * @param {import('./types.js').AttemptReport} report
 * @param {{ items: Record<string, { n: number, head: string }> } | null} branches  the meta row `rebuild` wrote
 * @param {import('./types.js').Attempt[]} rows  the attempts of the same item
 */
export function adoptable(report, branches, rows) {
  const parsed = parseAttemptId(report.id);
  if (!parsed || !['running', 'done'].includes(report.state)) return false;
  const newest = branches?.items?.[parsed.item];
  return newest?.n === parsed.n && rows.every((row) => row.n < parsed.n);
}

/**
 * The orders of one machine, the whole wanted set: every live attempt the coordinator placed
 * there; a stop, with its reason, for each attempt the machine last said it runs that is not in
 * that set; what was received, acked.
 * @param {{ name: string, reported?: string[], ackAttempts?: string[], usageUpTo?: number, logAcks?: { attempt: string, upTo: number }[], drained: { why: string } | null }} machine
 * @param {(import('./types.js').Attempt & { spec?: import('./types.js').AttemptSpec | null })[]} attempts  the rows of that machine
 * @param {number} now
 * @returns {import('./types.js').Orders}
 */
export function ordersFor(machine, attempts, now) {
  const run = attempts.filter((a) => isLive(a) && a.spec).map((a) => a.spec).sort((a, b) => (a.id < b.id ? -1 : 1));
  const running = new Set(run.map((s) => s.id));
  const why = new Map(attempts.map((a) => [a.id, a.life.why ?? 'lost']));
  const stop = (machine.reported ?? []).filter((id) => !running.has(id)).sort().map((attempt) => ({ attempt, why: why.get(attempt) ?? 'lost' }));
  return {
    v: PROTOCOL, kind: 'orders', machine: machine.name, at: now, run, stop,
    ack: { attempts: [...(machine.ackAttempts ?? [])].sort(), usage: machine.usageUpTo ?? 0, logs: machine.logAcks ?? [] },
    drain: machine.drained ? { why: machine.drained.why } : null,
  };
}

/** Two orders the same but for when they were written. */
export const sameOrders = (a, b) => Boolean(a && b) && same({ ...a, at: 0 }, { ...b, at: 0 });

/**
 * The derived state of an item at this tick, as its `events` row says it: held, waiting,
 * running, ready, merge-queued, merging, merged, stopped.
 * @param {{ item: import('./types.js').Item, control: import('./types.js').Control | null, next: { kind: string, reason?: string, attempt?: string, run?: string }, live: import('./types.js').Attempt | null, merge: import('./types.js').Merge | null }} input
 * @returns {{ state: string, cause: string | null, machine: string | null, attempt: string | null }}
 */
export function itemState({ item, control, next, live, merge }) {
  const at = (state, cause = null) => ({ state, cause, machine: live?.machine ?? null, attempt: live?.id ?? merge?.attempt ?? null });
  if (control?.kind === 'hold') return at('held', control.reason || null);
  if (live) return at('running', live.kind);
  if (item.wait) return at('waiting', item.wait.kind);
  if (next.kind === 'stopped') return at('stopped', next.reason ?? null);
  if (next.kind === 'merge') return at(merge ? ({ merging: 'merging', merged: 'merged' })[merge.life.state] ?? 'merge-queued' : 'merge-queued', merge && !['merging', 'merged'].includes(merge.life.state) ? merge.life.state : null);
  if (next.kind === 'run') return at('ready', next.run ?? null);
  return at('waiting', null);
}
