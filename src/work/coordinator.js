// The coordinator (part B, tasks 3.1, 3.2, 3.6): holds the lock, then ticks. One tick reads
// what is, asks the pure parts what to do, and writes the difference. Every step converges:
// a tick run twice, or after a crash at any point, leaves the same state, because each write
// is made in one transaction with the mark that says it was made.
//
// One tick, in this order (docs/work-architecture.md, "The loop"):
//   1. read fleet.yaml and each project (src/work/project.js)
//   2. apply the inbox: machine reports, in seq order (attempt moves, usage, logs)
//   3. apply ctl requests in seq order (src/work/ctl.js applyRequests)
//   4. decide: queue (A), next runs (C), pacing (C), placement (B), reservations (A)
//   5. write attempts, orders per machine, events; the merger (D) and stage runner (E) step
//   6. write status.json every 15 s (core/status.js), by rename
import { existsSync, mkdirSync } from 'node:fs';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { hostname as osHostname } from 'node:os';
import { join, resolve } from 'node:path';
import { FLEET_FILE, nameOf, readFleet } from '../hosts/config.js';
import { LEASE_MS, REQUEST_KEEP_MS, STATUS_EVERY_MS, attemptBranch, canMove, parseAttemptId, stageBranch } from './core/types.js';
import { encode, parseReport } from './core/protocol.js';
import { releaseElsewhere } from './core/report.js';
import { adoptable, attemptAfter, fleetLimits, isLive, itemState, ordersFor, place, runnerOf, sameOrders, whyNotStarted } from './core/placement.js';
import { buildQueue } from './core/queue.js';
import { highestPresent, numberedName, reserve } from './core/numbers.js';
import { nextRun, specOf } from './core/attempts.js';
import { agentsOf, reviewsNote } from './core/work-file.js';
import { pace, wrongAccounts } from './core/usage.js';
import { DEFAULT_RUNNER, accountsOf, placeableRunners } from './core/runners.js';
import { printable } from './core/secret.js';
import { git as realGit } from './git.js';
import { storeLogs, pruneLogs } from './logs.js';
import { applyRequests } from './ctl.js';
import { readProject as realReadProject } from './project.js';
import { checksFolder, createMerger, outside, parseMergeSubject } from './merge.js';
import { createStageRunner } from './release.js';
import { createRunner } from './attempt.js';
import { STATE_FILE } from './state.js';
import { statusOf } from './core/status.js';
import { STALL_AGAIN_MS, STALL_SAY_MS, stallOf } from './core/stall.js';
import { WAKE_FILE, createWake, listenWake } from './wake.js';
import { createAlerts } from './alert.js';

export { STATE_FILE };
/** Where the coordinator writes the page's view of the work, beside its state (task 6.1). */
export const STATUS_FILE = '.runline/status.json';

export const TICK_MS = 3_000;
const PRUNE_EVERY_MS = 3_600_000;
const USAGE_READ_MS = 32 * 86_400_000;
const INBOX_KEEP_MS = 3_600_000; // reports as received, an hour once applied: each holds up to a few MB of logs, and a machine syncs every few seconds
export { LOCK_FILE } from './lock.js';

/** The pure calls of the other parts, given so a test can fake each. */
export const PARTS = Object.freeze({ buildQueue, highestPresent, numberedName, reserve, nextRun, specOf, pace, wrongAccounts, storeLogs, pruneLogs, applyRequests });

/**
 * Everything the coordinator touches from outside, given.
 * @typedef {object} CoordinatorDeps
 * @property {import('./core/types.js').Clock} clock
 * @property {import('./core/types.js').State} state
 * @property {string} root            the folder of fleet.yaml and of the state
 * @property {string[]} projects       the folders of the projects' clones
 * @property {string} machine          this machine's name in fleet.yaml
 * @property {(folder: string) => Promise<import('./project.js').ProjectSnapshot>} readProject
 * @property {{ step: (now: number) => Promise<void> }[]} [workers]  steps every tick, whatever was read
 * @property {(snapshot: import('./project.js').ProjectSnapshot, queue: import('./core/types.js').Queue, runners: ReadonlySet<import('./core/types.js').RunnerName>) => Promise<{ step: (now: number) => Promise<void> }[]>} [workersOf]  the workers of a project read this tick: its merger (D) and stage runner (E); `runners`, those the fleet can place, for the merge review
 * @property {() => Promise<object>} [fleet]   the fleet as readFleet gives it; by default read from root
 * @property {(snapshot: import('./project.js').ProjectSnapshot) => Promise<{ project: string, branch: string, head: string }[]>} [branchesOf]  attempt branches of a project's remote, for the rebuild
 * @property {(snapshot: import('./project.js').ProjectSnapshot) => Promise<import('./core/types.js').Merge[]>} [mergesOf]  the merges its integration branch holds, for the rebuild
 * @property {(snapshot: import('./project.js').ProjectSnapshot, branches: { project: string, branch: string, head: string }[]) => Promise<{ project: string, resource: string, number: number, item: string }[]>} [numbersOf]  the numbers the newest attempt branch of each item adds, for the rebuild
 * @property {(snapshot: import('./project.js').ProjectSnapshot) => Promise<{ project: string, stage: string, commit: string }[]>} [stagesOf]  the commit each stage branch holds, for the rebuild
 * @property {Partial<typeof PARTS>} [parts]
 * @property {(rows: Parameters<typeof statusOf>[0]) => Promise<void>} [writeStatus]  task 6.1, every 15 s; none: no status.json
 * @property {(line: string) => void} [say]   what went wrong in a worker or a project, for the person
 * @property {ReturnType<typeof createWake>} [wake]  ends the wait between two ticks when something the loop waits for happened
 * @property {{ person: string, user: string } | null} [keyboard]  runline work local --as: whose word a session of `user` approves with (ctl applyRequests); never on a fleet
 */

/**
 * @param {CoordinatorDeps} deps
 * @returns {{ tick: () => Promise<void>, run: (signal: AbortSignal) => Promise<void> }}
 */
export function createCoordinator(deps) {
  const { clock, state, root, projects, machine: me, workers = [], say = () => {}, alerts = createAlerts({ url: null }) } = deps;
  const readProjectOf = deps.readProject ?? ((folder) => realReadProject(folder));
  const fleetOf = deps.fleet ?? (() => readFleetFile(root));
  const branchesOf = deps.branchesOf ?? attemptBranchesOf;
  const mergesOf = deps.mergesOf ?? integrationMergesOf;
  const numbersOf = deps.numbersOf ?? branchNumbersOf;
  const stagesOf = deps.stagesOf ?? stageBranchesOf;
  const parts = { ...PARTS, ...deps.parts };
  const wake = deps.wake ?? createWake(clock);
  const startedAt = clock.now();
  state.put('meta', { name: 'startedAt', value: startedAt });
  let statusAt = -Infinity;

  async function tick() {
    const now = clock.now();
    const fleet = await fleetOf();
    const snapshots = [];
    let allRead = true;
    for (const folder of projects) {
      try {
        const snapshot = await readProjectOf(folder);
        if (snapshot.work) snapshots.push(snapshot);
        else {
          allRead = false;
          say(`${folder}: its work file is refused, ${snapshot.problems.length} problem(s); its items wait`);
        }
      } catch (error) {
        allRead = false;
        say(`${folder}: ${error.message}`);
      }
    }
    if (!state.get('meta', 'branches') && allRead) await rebuildFrom(snapshots, now);

    applyInbox(state, parts, now, { held: new Map(fleet.machines.map((m) => [m.name, accountsOf(fleet, m)])), say });
    const queues = snapshots.map((snapshot) => ({ snapshot, queue: parts.buildQueue({ work: snapshot.work, tasks: snapshot.tasks, active: activeItems(state, snapshot.work.project) }) }));
    parts.applyRequests(state, (at) => ctlView(state, queues, fleet, at), now, { keyboard: deps.keyboard ?? null });
    if (state.get('meta', 'branches')) decide(fleet, queues, now);

    const stepping = [...workers];
    for (const { snapshot, queue } of queues) {
      try {
        stepping.push(...(await deps.workersOf?.(snapshot, queue, placeableRunners(fleet)) ?? []));
      } catch (error) {
        say(`${snapshot.folder}: its workers cannot start: ${error.message}`);
      }
    }
    for (const worker of stepping) {
      try {
        await worker.step(now);
      } catch (error) {
        say(`a worker failed: ${error.message}`);
      }
    }
    watchStalls(queues, now);
    watchMachines(fleet, now);
    prune(now);
    if (deps.writeStatus && now - statusAt >= STATUS_EVERY_MS) {
      await deps.writeStatus({
        now, coordinator: { machine: me, pid: process.pid, startedAt }, fleet,
        machines: state.list('machines'), attempts: state.list('attempts'), merges: state.list('merges'), stageRuns: state.list('stageRuns'),
        projects: queues.map(({ snapshot, queue }) => ({ project: snapshot.work.project, stages: snapshot.work.release?.stages ?? [], queue })),
        items: state.get('meta', 'items')?.items ?? {}, usage: state.list('usage', (u) => u.at > now - USAGE_READ_MS),
        cleared: clearedOf(state),
        stalled: state.list('meta', (row) => row.name.startsWith('stalled:') && row.saidAt != null).map((row) => ({ project: row.name.slice('stalled:'.length), since: row.since, why: row.why })),
      });
      statusAt = now;
    }
  }

  /**
   * A project where nothing runs or merges while open tasks remain is said, with why, once it lasts
   * STALL_SAY_MS, then every STALL_AGAIN_MS, and again when it runs. Kept in the meta table, so the
   * status file names it (2026-12-06: a project sat idle for a day and nothing said so).
   */
  function watchStalls(queues, now) {
    for (const { snapshot, queue } of queues) {
      const project = snapshot.work.project;
      const name = `stalled:${project}`;
      const row = state.get('meta', name);
      const pause = state.get('meta', `paused:${project}`)?.paused === true ? state.get('meta', `paused:${project}`)
        : state.get('meta', 'paused:*')?.paused === true ? state.get('meta', 'paused:*') : null;
      const stall = stallOf({ queue, active: activeItems(state, project), items: state.get('meta', 'items')?.items ?? {}, paused: pause ? (pause.by ?? 'a person') : null });
      if (!stall) {
        if (row) {
          state.remove('meta', name);
          if (row.saidAt != null) say(`${project} runs again`);
        }
        alerts.good(name, `runline: ${project} runs again`, `${project} runs again.`);
        continue;
      }
      const since = row?.since ?? now;
      const due = now - since >= STALL_SAY_MS && (row?.saidAt == null || now - row.saidAt >= STALL_AGAIN_MS);
      if (due) say(`STALLED ${project}: nothing runs or merges and ${stall.open} open task${stall.open === 1 ? '' : 's'} remain: ${stall.why.join('; ')}`);
      if (now - since >= STALL_SAY_MS) alerts.bad(name, `runline: ${project} is stalled`, `Nothing runs or merges in ${project}; ${stall.open} open task${stall.open === 1 ? '' : 's'}: ${stall.why.join('; ')}.`);
      state.put('meta', { name, since, why: stall.why, saidAt: due ? now : row?.saidAt ?? null });
    }
  }

  /** A machine with slots that has not synced within the lease is alerted; its first sync after says it is back. */
  function watchMachines(fleet, now) {
    for (const m of fleet?.machines ?? []) {
      if (m.work === false || !(m.slots > 0)) continue;
      const row = state.get('machines', m.name);
      const key = `silent:${m.name}`;
      if (row?.lastSyncAt != null && now - row.lastSyncAt > LEASE_MS) {
        alerts.bad(key, `runline: ${m.name} does not answer`, `${m.name} has not synced with the coordinator for ${Math.round((now - row.lastSyncAt) / 60_000)} minutes.`);
      } else if (row?.lastSyncAt != null) alerts.good(key, `runline: ${m.name} answers again`, `${m.name} syncs again.`);
    }
  }

  async function rebuildFrom(snapshots, now) {
    const branches = [];
    const merges = [];
    const reservations = [];
    const stages = [];
    for (const snapshot of snapshots) {
      const own = await branchesOf(snapshot);
      branches.push(...own);
      merges.push(...await mergesOf(snapshot));
      reservations.push(...await numbersOf(snapshot, own));
      stages.push(...await stagesOf(snapshot));
    }
    const { rebuild } = await import('./state.js');
    rebuild(state, { branches, merges, reservations, stages, now });
  }

  function decide(fleet, queues, now) {
    const machines = fleet.machines.map((m) => ({ m, row: state.get('machines', m.name) ?? emptyMachine(m.name) }));
    const held = new Map(fleet.machines.map((m) => [m.name, accountsOf(fleet, m)]));
    const runners = placeableRunners(fleet);
    const wrong = parts.wrongAccounts(machines.map(({ m, row }) => ({
      machine: m.name, held: held.get(m.name), seen: Object.entries(row.accountsSeen ?? {}).map(([runner, account]) => ({ runner, account })),
    })));
    const usage = state.list('usage', (u) => u.at > now - USAGE_READ_MS);
    const cleared = clearedOf(state);
    const paces = new Map(Object.entries(fleet.accounts ?? {}).map(([label, account]) => [label, parts.pace({
      samples: usage.filter((u) => u.account === label || (u.account === null && held.get(u.machine)?.[DEFAULT_RUNNER] === label)),
      account: { label, kind: account.kind, monthlyCapUsd: account.monthlyCap ?? null }, now, clearedAt: cleared[label] ?? null,
    })]));
    const attempts = state.list('attempts');
    const live = attempts.filter(isLive);
    const pausedAll = state.get('meta', 'paused:*')?.paused === true;
    const branches = state.get('meta', 'branches')?.items ?? {};

    const runs = [];
    const states = new Map();
    const stops = [];
    // the numbers of a merged item are on the integration branch now: held as merged, never given again
    const merged = new Set(state.list('merges', (m) => m.life.state === 'merged').map((m) => m.item));
    const reserved = state.list('reservations', (r) => r.state === 'held' && merged.has(r.item)).map((r) => ({ ...r, state: 'merged' }));
    const filled = [];
    for (const { snapshot, queue } of queues) {
      const { work } = snapshot;
      const mine = attempts.filter((a) => a.item.startsWith(`${work.project}/`));
      const open = new Set(queue.items.map((i) => i.id));
      for (const attempt of live) if (attempt.item.startsWith(`${work.project}/`) && !open.has(attempt.item)) stops.push({ kind: 'stop', attempt: attempt.id, why: 'person' });
      const paused = pausedAll || state.get('meta', `paused:${work.project}`)?.paused === true;
      const wanted = [];
      const adopted = [];
      for (const item of queue.items) {
        const rows = mine.filter((a) => a.item === item.id).sort((a, b) => a.n - b.n);
        const control = state.get('controls', item.id);
        const liveRow = rows.find(isLive) ?? null;
        if (liveRow && control?.kind === 'stop') stops.push({ kind: 'stop', attempt: liveRow.id, why: 'person' });
        if (liveRow && !liveRow.spec) adopted.push({ item, row: liveRow });
        const next = item.wait ? { kind: 'wait' } : parts.nextRun({ attempts: rows, control, allowed: work.agents?.attempts ?? 3, fixes: agentsOf(work).fixes });
        const newest = rows.at(-1);
        // a merge row is keyed by the attempt it merges, the work or fix before the clean review
        const mergeOf = next.kind === 'merge' ? next.attempt : newest?.id;
        const derived = itemState({ item, control, next, live: liveRow, merge: mergeOf ? state.get('merges', mergeOf) : null });
        // a ready item keeps, as its cause, why it was not started: a person paused it, or what placement says below
        states.set(item.id, derived.state === 'ready' ? { ...derived, cause: paused ? 'person' : 'head' } : derived);
        if (next.kind === 'run' && !item.wait && !paused && !liveRow) wanted.push({ item, next, rows });
      }
      // numbers for every item about to run, in queue order, before any spec names them
      const reservations = state.list('reservations', (r) => r.project === work.project).map((r) => reserved.find((m) => m.id === r.id) ?? r);
      for (const [resource, { name: pattern }] of Object.entries(work.numbered ?? {})) {
        const items = wanted.filter(({ item }) => item.numbered.includes(resource)).map(({ item }) => item.id);
        if (!items.length) continue;
        const present = parts.highestPresent(snapshot.numberedFiles?.[resource] ?? [], pattern);
        const added = parts.reserve({ project: work.project, resource, present, items, reservations: reservations.filter((r) => r.resource === resource), now });
        reserved.push(...added);
        reservations.push(...added);
      }
      const numbersOf = (item) => reservations.filter((r) => r.item === item.id && r.state === 'held')
        .map((r) => ({ resource: r.resource, number: r.number, name: parts.numberedName(work.numbered[r.resource].name, r.number) }));
      // a spec that cannot be built (an attempt number past a999) stops its item alone, said, and the tick goes on
      // the account is the machine's account of the spec's runner, set where the machine is known
      const specFor = (item, run) => {
        try {
          return parts.specOf({ item, run, project: snapshot, numbers: numbersOf(item), account: null, runners });
        } catch (error) {
          states.set(item.id, { state: 'stopped', cause: `its next attempt cannot be ordered: ${error.message}` });
          return null;
        }
      };
      for (const { item, next, rows } of wanted) {
        const n = Math.max(next.n, (rows.at(-1)?.n ?? 0) + 1, (branches[item.id]?.n ?? 0) + 1);
        const from = next.from ?? snapshot.integrationHead;
        const spec = from ? specFor(item, { ...next, n, from }) : null;
        if (spec) runs.push({ spec, folders: item.folders, behind: item.behind });
      }
      // an attempt adopted after a rebuild gets its spec back, so its orders name it
      for (const { item, row } of adopted) {
        const spec = specFor(item, { run: row.kind, n: row.n, from: row.from });
        if (spec) filled.push({ id: row.id, spec: { ...spec, account: held.get(row.machine)?.[runnerOf(spec)] ?? null } });
      }
    }

    const view = {
      now, startedAt, coordinator: me, live, runs,
      machines: machines.map(({ m, row }) => ({
        row: { ...row, drained: row.drained ?? drainOf(wrong, m.name, now) }, slots: m.slots ?? 0, limits: fleetLimits(m.limits),
        paces: Object.fromEntries(Object.entries(held.get(m.name)).map(([runner, label]) => [runner, paces.get(label) ?? { kind: 'none', percent: 100, window: 'no account', resetAt: null }])),
      })),
    };
    const decisions = place(view);
    for (const [item, cause] of whyNotStarted(view, decisions)) states.set(item, { ...states.get(item), cause });
    const slots = Object.fromEntries(fleet.machines.map((m) => [m.name, { slots: m.work === false ? 0 : m.slots ?? 0, accounts: held.get(m.name) }]));

    state.transaction(() => {
      for (const r of reserved) state.put('reservations', { ...r, id: `${r.project}/${r.resource}/${r.number}` });
      for (const { machine, why } of wrong) {
        const row = state.get('machines', machine) ?? emptyMachine(machine);
        if (!row.drained) state.put('machines', { ...row, drained: { by: 'runline', why, at: now } });
      }
      for (const { id, spec } of filled) state.put('attempts', { ...state.get('attempts', id), spec });
      for (const decision of [...stops, ...decisions]) {
        if (decision.kind === 'start') {
          const { spec, machine } = decision;
          const { item, n } = parseAttemptId(spec.id);
          state.put('attempts', {
            id: spec.id, item, n, kind: spec.kind, machine, branch: spec.branch, from: spec.from, orderedAt: now,
            life: { state: 'ordered' }, pushed: null, spec: { ...spec, account: held.get(machine)?.[runnerOf(spec)] ?? null },
          });
          states.set(item, { state: 'running', cause: spec.kind, machine, attempt: spec.id });
        } else if (decision.kind === 'stop') {
          const row = state.get('attempts', decision.attempt);
          if (row && canMove(row.life.state, 'requeued')) state.put('attempts', { ...row, life: { state: 'requeued', endedAt: now, why: decision.why }, endSeenAt: now });
        }
      }
      writeOrders(state, fleet, now);
      writeEvents(state, queues, states, now);
      writeFleet(state, slots, now);
      writeReviews(state, reviewNotes(queues, fleet));
      // the inbox rows these orders were decided from: sync answers a line once its decision is here
      const inbox = state.get('meta', 'inbox')?.seq ?? 0;
      if (state.get('meta', 'decided')?.inbox !== inbox) state.put('meta', { name: 'decided', inbox });
    });
  }

  function prune(now) {
    const last = state.get('meta', 'prunedAt')?.value ?? -Infinity;
    if (now - last < PRUNE_EVERY_MS) return;
    parts.pruneLogs(state, now);
    state.transaction(() => {
      state.prune('requests', now - REQUEST_KEEP_MS);
      state.prune('usage', now - USAGE_READ_MS);
      state.prune('inbox', now - INBOX_KEEP_MS, state.get('meta', 'inbox')?.seq ?? 0);
      state.put('meta', { name: 'prunedAt', value: now });
    });
  }

  async function run(signal) {
    while (!signal.aborted) {
      try {
        await tick();
      } catch (error) {
        say(`a tick failed: ${error.stack ?? error.message}`);
      }
      // the period is the fallback: a ring (a finished attempt, a merge or a stage phase that
      // ended, a ctl request) brings the next tick now, and the tick still reads every row itself
      await wake.wait(TICK_MS, signal);
    }
  }

  return { tick, run };
}

const emptyMachine = (name) => ({ name, lastSyncAt: null, metrics: null, accountsSeen: {}, away: null, drained: null, measured: { loadPerAttempt: 1.8, memoryPerAttempt: 1e9 } });
const drainOf = (wrong, machine, now) => {
  const found = wrong.find((w) => w.machine === machine);
  return found ? { by: 'runline', why: found.why, at: now } : null;
};

/**
 * Items whose folders are busy: a live attempt, a finished one on its way to a merge, or a merge
 * under way. A merged item holds nothing: its newest attempt is the clean review that sent it.
 */
function activeItems(state, project) {
  const newest = new Map();
  for (const a of state.list('attempts', (row) => row.item.startsWith(`${project}/`))) if ((newest.get(a.item)?.n ?? 0) < a.n) newest.set(a.item, a);
  const merged = new Set(state.list('merges', (m) => m.project === project && m.life.state === 'merged').map((m) => m.item));
  return [...newest.values()].filter((a) => !merged.has(a.item) && (isLive(a) || ['done', 'reviewed'].includes(a.life.state) || state.get('merges', a.id)?.life.state === 'merging')).map((a) => a.item).sort();
}

/**
 * Step 2: each inbox row after the last applied, in its own transaction with the mark of the
 * last applied seq, so a crash applies it again whole or not at all. `held`: the account of each
 * runner fleet.yaml gives each machine (accountsOf); a usage sample naming another account than
 * the machine's of its attempt's runner is dropped and said.
 * @param {{ held?: Map<string, Partial<Record<import('./core/types.js').RunnerName, string>>>, say?: (line: string) => void }} [fleet]
 */
export function applyInbox(state, parts, now, { held = new Map(), say = () => {} } = {}) {
  const after = state.get('meta', 'inbox')?.seq ?? 0;
  const branches = state.get('meta', 'branches');
  for (const row of state.since('inbox', after)) {
    state.transaction(() => {
      const got = parseReport(row.line, row.machine);
      if (got.ok) applyReport(state, parts, row, got.report, branches, now, { held: held.get(got.report.machine) ?? {}, say });
      state.put('meta', { name: 'inbox', seq: row.seq });
    });
  }
}

function applyReport(state, parts, received, report, branches, now, { held, say }) {
  const machine = report.machine;
  const before = state.get('machines', machine) ?? emptyMachine(machine);
  // an ordered attempt this report does not name: one more report its machine has not taken it in
  const named = new Set(report.attempts.map((a) => a.id));
  for (const row of state.list('attempts', (a) => a.machine === machine && a.life.state === 'ordered' && !named.has(a.id))) {
    state.put('attempts', { ...row, unnamed: (row.unnamed ?? 0) + 1 });
  }
  for (const said of report.attempts) {
    const row = state.get('attempts', said.id);
    if (!row) {
      const parsed = parseAttemptId(said.id);
      const rows = state.list('attempts', (a) => a.item === parsed.item);
      if (!adoptable(said, branches, rows)) continue;
      const head = said.head ?? branches.items[parsed.item].head;
      state.put('attempts', {
        id: said.id, item: parsed.item, n: parsed.n, kind: 'work', machine, branch: attemptBranch(said.id), from: head, orderedAt: received.at,
        life: said.state === 'running' ? { state: 'running', startedAt: said.startedAt, head: said.head } : { state: 'done', endedAt: said.endedAt, head: said.head },
        ...(said.state !== 'running' && { endSeenAt: received.at }),
        pushed: head, spec: null,
      });
      continue;
    }
    if (row.machine !== machine) continue;
    const next = attemptAfter(row, said);
    // the end on the coordinator's clock, beside the one the machine said: the report reads this one
    if (next) state.put('attempts', isLive(next) ? next : { ...next, endSeenAt: received.at });
  }
  // a machine speaks for its own account of each runner only: a sample naming another is dropped, and said
  const runnerOfSample = (u) => runnerOf(state.get('attempts', u.attempt)?.spec);
  const own = (u) => held[runnerOfSample(u)] ?? null;
  const fresh = report.usage.filter((u) => u.at > (before.usageUpTo ?? 0));
  const others = fresh.filter((u) => u.account !== null && u.account !== own(u));
  for (const sample of fresh) if (!others.includes(sample)) state.append('usage', { ...sample, machine });
  for (const [, n] of Map.groupBy(others, (u) => `${u.account} ${own(u)}`)) say(`${machine} reported ${n.length} usage sample${n.length === 1 ? '' : 's'} for the account ${printable(n[0].account)}, not its own ${own(n[0]) ?? 'none'}: dropped`);
  const logAcks = report.logs.length ? parts.storeLogs(state, machine, report.logs, now) : [];
  // the account its attempts of each runner run under: another than its own, when one says so, drains the machine
  const seen = { ...before.accountsSeen };
  for (const [runner, said] of Map.groupBy(report.usage.filter((u) => u.account), runnerOfSample)) {
    seen[runner] = said.findLast((u) => u.account !== (held[runner] ?? null))?.account ?? said.at(-1).account;
  }
  state.put('machines', {
    ...before,
    lastSyncAt: received.at,
    metrics: report.metrics,
    away: report.away,
    accountsSeen: seen,
    running: report.attempts.filter((a) => a.state === 'running').length,
    reported: report.attempts.filter((a) => a.state === 'running').map((a) => a.id).sort(),
    ackAttempts: report.attempts.filter((a) => a.state !== 'running').map((a) => a.id).sort(),
    usageUpTo: Math.max(before.usageUpTo ?? 0, ...report.usage.map((u) => u.at)),
    logAcks: mergeAcks(before.logAcks ?? [], logAcks),
  });
}

const mergeAcks = (old, fresh) => {
  const upTo = new Map(old.map((a) => [a.attempt, a.upTo]));
  for (const a of fresh) upTo.set(a.attempt, Math.max(upTo.get(a.attempt) ?? 0, a.upTo));
  return [...upTo].sort(([a], [b]) => (a < b ? -1 : 1)).map(([attempt, n]) => ({ attempt, upTo: n })).slice(-200);
};

/**
 * Step 5: the orders of each machine of the fleet that has reported, written only when they
 * changed. A machine not read yet gets none: sync then keeps its attempts going (sync.js).
 */
function writeOrders(state, fleet, now) {
  for (const { name } of fleet.machines) {
    const row = state.get('machines', name);
    if (!row?.lastSyncAt) continue;
    const orders = ordersFor(row, state.list('attempts', (a) => a.machine === name), now);
    const stored = state.get('orders', name);
    if (stored && sameOrders(JSON.parse(stored.line), orders)) continue;
    state.put('orders', { machine: name, line: encode(orders) });
  }
}

/** Step 5: an events row for each item whose derived state changed, and `gone` for a ticked one. */
function writeEvents(state, queues, states, now) {
  const before = state.get('meta', 'items')?.items ?? {};
  const after = { ...before };
  const read = new Set(queues.map(({ snapshot }) => snapshot.work.project));
  for (const [item, said] of states) {
    const was = before[item];
    if (was && was.state === said.state && was.cause === said.cause && was.machine === said.machine && was.attempt === said.attempt) continue;
    state.append('events', { at: now, item, ...said, stage: null });
    after[item] = { state: said.state, cause: said.cause, machine: said.machine, attempt: said.attempt };
  }
  for (const item of Object.keys(before)) {
    if (states.has(item) || !read.has(item.split('/')[0])) continue;
    state.append('events', { at: now, item, state: 'gone', cause: null, machine: null, attempt: null, stage: null });
    delete after[item];
  }
  state.put('meta', { name: 'items', items: after });
}

/**
 * Step 5: the slots and account of each machine, kept with the time they changed, so the record
 * of a run says how many slots it had (the report's idle slot time).
 */
function writeFleet(state, machines, now) {
  const history = state.get('meta', 'fleet')?.history ?? [];
  if (JSON.stringify(history.at(-1)?.machines) === JSON.stringify(machines)) return;
  state.put('meta', { name: 'fleet', history: [...history, { at: now, machines }] });
}

/** By project, why its reviews are not cross-runner on this fleet (reviewsNote); none when they are. */
function reviewNotes(queues, fleet) {
  const runners = placeableRunners(fleet);
  return Object.fromEntries(queues.map(({ snapshot: { work } }) => [work.project, reviewsNote(agentsOf(work), runners)]).filter(([, note]) => note));
}

/** The notes the report reads (meta `reviews`), written when they change. */
function writeReviews(state, notes) {
  if (JSON.stringify(state.get('meta', 'reviews')?.notes ?? {}) === JSON.stringify(notes)) return;
  state.put('meta', { name: 'reviews', notes });
}

/** When a person last cleared the usage pause of each account (ctl unpause), by label. */
const clearedOf = (state) => Object.fromEntries(Object.entries(state.get('meta', 'usage-cleared')?.accounts ?? {}).map(([label, { at }]) => [label, at]));

function ctlView(state, queues, fleet, now) {
  return {
    now, owner: fleet?.owner ?? null, accounts: Object.keys(fleet?.accounts ?? {}),
    projects: queues.map(({ snapshot: { work } }) => ({ project: work.project, people: work.people ?? [], stages: work.release?.stages ?? [], forbids: work.guard.forbid })),
    items: queues.flatMap(({ queue }) => queue.items),
    controls: state.list('controls'),
    machines: state.list('machines'),
    stageRuns: state.list('stageRuns'),
    approvals: state.list('approvals'),
    log: state.list('requests'),
    paused: state.list('meta').filter((row) => row.name.startsWith('paused:')),
    reviews: fleet ? reviewNotes(queues, fleet) : {},
  };
}

async function readFleetFile(root) {
  const path = join(root, FLEET_FILE);
  const { fleet, problems } = readFleet(await readFile(path, 'utf8'), { file: path });
  if (!fleet) throw new Error(`${path} is refused: ${problems.map((p) => p.message ?? JSON.stringify(p)).join('; ')}`);
  return fleet;
}

/** The attempt branches of a project's remote, for the rebuild of a lost state. */
async function attemptBranchesOf(snapshot, git = realGit) {
  const got = await git(snapshot.folder, ['ls-remote', '--heads', snapshot.remote, 'refs/heads/run/*']);
  if (got.code !== 0) throw new Error(`${snapshot.folder}: the attempt branches cannot be listed: ${got.err.trim()}`);
  return got.out.split('\n').filter(Boolean).map((line) => {
    const [head, ref] = line.split('\t');
    return { project: snapshot.work.project, branch: ref.replace(/^refs\/heads\//, ''), head };
  });
}

/**
 * The numbered files the newest attempt branch of each item adds to the integration branch, as
 * the numbers that item holds, for the rebuild of a lost state. The project reader fetched every
 * branch, so the heads are here.
 */
async function branchNumbersOf(snapshot, branches, git = realGit) {
  const numbered = Object.entries(snapshot.work.numbered ?? {});
  if (!numbered.length) return [];
  const { newestBranches } = await import('./state.js');
  const out = [];
  for (const [item, { head }] of Object.entries(newestBranches(branches))) {
    const got = await git(snapshot.folder, ['-c', 'core.quotePath=false', 'diff', '--name-only', '--no-renames', '--diff-filter=A', `refs/remotes/origin/${snapshot.work.integration}...${head}`]);
    if (got.code !== 0) throw new Error(`${snapshot.folder}: the files of ${head.slice(0, 12)} cannot be read: ${got.err.trim()}`);
    const added = got.out.split('\n').filter(Boolean);
    for (const [resource, { folder, name }] of numbered) {
      const prefix = `${folder.replace(/\/+$/, '')}/`;
      for (const file of added.filter((f) => f.startsWith(prefix) && !f.slice(prefix.length).includes('/'))) {
        const number = highestPresent([file.slice(prefix.length)], name);
        if (number) out.push({ project: snapshot.work.project, resource, number, item });
      }
    }
  }
  return out;
}

/** The commit each stage branch `env/<stage>` of a project's remote holds, for the rebuild of a lost state. */
async function stageBranchesOf(snapshot, git = realGit) {
  const stages = snapshot.work.release?.stages ?? [];
  if (!stages.length) return [];
  const got = await git(snapshot.folder, ['ls-remote', '--heads', snapshot.remote, 'refs/heads/env/*']);
  if (got.code !== 0) throw new Error(`${snapshot.folder}: the stage branches cannot be listed: ${got.err.trim()}`);
  const heads = new Map(got.out.split('\n').filter(Boolean).map((line) => line.split('\t')).map(([commit, ref]) => [ref, commit]));
  return stages.flatMap(({ name }) => {
    const commit = heads.get(`refs/heads/${stageBranch(name)}`);
    return commit ? [{ project: snapshot.work.project, stage: name, commit }] : [];
  });
}

/**
 * The merges of a project's integration branch, oldest first, from the subjects the merger wrote,
 * for the rebuild of a lost state, each with its whole message (its `Tested:` trailers, read by the
 * rebuild). `at` is left to the rebuild: git's dates are another clock.
 */
async function integrationMergesOf(snapshot, git = realGit) {
  const got = await git(snapshot.folder, ['log', '--reverse', '--first-parent', '--format=%H%x1f%B%x1e', `refs/remotes/origin/${snapshot.work.integration}`]);
  if (got.code !== 0) throw new Error(`${snapshot.folder}: the merges of ${snapshot.work.integration} cannot be read: ${got.err.trim()}`);
  return got.out.split('\x1e').map((one) => one.replace(/^\n/, '')).filter(Boolean).flatMap((one) => {
    const [commit, message = ''] = one.split('\x1f');
    const said = parseMergeSubject(message.split('\n')[0]);
    return said ? [{ project: snapshot.work.project, ...said, life: { state: 'merged', at: null, commit }, message }] : [];
  });
}

/**
 * The status writer of a coordinator whose fleet.yaml is in `root`: the value of statusOf,
 * written to a temporary file then renamed over status.json, so a reader sees a whole file.
 * Mode 0600: it holds words machines and agents wrote, read by the coordinator's own user.
 */
export function statusWriter(root) {
  const path = join(root, STATUS_FILE);
  return async (rows) => {
    mkdirSync(join(root, '.runline'), { recursive: true });
    await writeFile(`${path}.tmp`, `${JSON.stringify(statusOf(rows))}\n`, { mode: 0o600 });
    await rename(`${path}.tmp`, path);
  };
}

/**
 * The review agent D's merger asks for: C's runner on the coordinator, the reviews of one merge at a time (a batch asks for several at once),
 * waited for. Its verdict is kept, never forgotten: the runner starts an id once, and a merge
 * undone by a push race asks the same review again. A review the runner reports lost (the
 * coordinator died while it ran) is no verdict: it is asked again under the next id, `<id>.2`,
 * `<id>.3`, so a restart walks the same ids to the first one that ended. `wait` is how it waits
 * between two looks; a `signal` aborted (the merge job is given up) ends the wait at once. `env`
 * is the review agent's whole environment (`checkEnv`), never the coordinator's.
 */
export function reviewer(runner, wait) {
  return async (spec, cwd, signal, env) => {
    for (let k = 1; ; k += 1) {
      const id = k === 1 ? spec.id : `${spec.id}.${k}`;
      runner.start({ ...spec, id }, env);
      let got;
      for (;;) {
        if (signal?.aborted) throw new Error('the merge was given up during its review');
        got = runner.report().find((r) => r.id === id);
        if (got && got.state !== 'running') break;
        await wait();
      }
      if (got.state === 'reviewed') return { findings: got.findings };
      if (got.state === 'requeued' && got.why === 'lost') continue;
      return { findings: [`the review did not end: ${got.state}${got.reason ? `, ${got.reason.kind}` : ''}${got.why ? `, ${got.why}` : ''}`] };
    }
  };
}

/**
 * The coordinator with every real part: A's project reader and queue, B's placement, C's attempt
 * policy, pacing and logs, D's ctl and one merger per project, E's stage runner for each project
 * with a release section (the coordinator is the release machine: runCoordinator refuses any other). What the CLI runs; a
 * test gives its own clock, state and fleet.
 * `reviewWait`: how the merge review waits between two looks at its agent; by default until its agent ends, two seconds at most.
 * @param {{ clock: import('./core/types.js').Clock, state: import('./core/types.js').State, root: string, projects: string[], machine: string, env: Record<string, string>, say?: (line: string) => void, fleet?: () => Promise<object>, readProject?: CoordinatorDeps['readProject'], reviewWait?: () => Promise<void> }} deps
 * @returns {ReturnType<typeof createCoordinator> & { idle: (which?: { merges?: boolean }) => Promise<void>, halt: () => Promise<void>, wake: ReturnType<typeof createWake> }}
 *   idle: the stage commands and the merges started so far have ended (`merges: false`: the stage commands only);
 *   halt: the merges under way are given up, as by a process that dies, and a later coordinator runs them again
 */
export function coordinatorOf({ clock, state, root, projects, machine, env, say, fleet, readProject = realReadProject, reviewWait, keyboard = null }) {
  // the merge reviews run outside the root, with the environment each merge gives (`checkEnv`); none given, nothing but PATH.
  // A review is read the moment its agent ends; two seconds is only the fallback
  const reviewEnded = createWake(clock);
  const review = reviewer(createRunner({ clock, folder: outsideRoot(root, join(checksFolder(root), 'reviews')), env: { PATH: env.PATH ?? '/usr/bin:/bin' }, onEnd: reviewEnded.ring }), reviewWait ?? (() => reviewEnded.wait(2_000)));
  const wake = createWake(clock);
  const workersOf = projectWorkers({ clock, state, root, env, review, onEnd: wake.ring, say });
  const alerts = createAlerts({ url: env.RUNLINE_ALERT_URL, now: clock.now, say });
  return { ...createCoordinator({ clock, state, root, projects, machine, readProject, fleet, say, workersOf, wake, writeStatus: statusWriter(root), keyboard, alerts }), idle: workersOf.idle, halt: workersOf.halt, wake };
}

/**
 * The workers of each project, made at the first tick that reads it: its merger, and its stage
 * runner once it has a release section. Both work in a clone of their own,
 * `<root>/.runline/clones/<project>`, never in the person's checkout, which the merger resets and
 * cleans. Each step sees the project as the tick read it, and the stages as written now.
 */
export function projectWorkers({ clock, state, root, env, review, onEnd, say, git = realGit }) {
  const made = new Map();
  const workersOf = async (snapshot, queue, runners) => {
    const { project } = snapshot.work;
    let one = made.get(project);
    if (!one) {
      const folder = join(root, '.runline', 'clones', project);
      if (!existsSync(join(folder, '.git'))) {
        mkdirSync(join(root, '.runline', 'clones'), { recursive: true });
        const cloned = await git(root, ['clone', '-q', snapshot.remote, folder]);
        if (cloned.code !== 0) throw new Error(`git clone ${snapshot.remote}: ${cloned.err.trim()}`);
      }
      one = { folder, latest: null, stages: null };
      one.merger = createMerger({ clock, state, project, folder, env, review, onEnd, say, checks: outsideRoot(root, checksFolder(folder)), read: async () => ({ work: one.latest.snapshot.work, items: one.latest.queue.items, project: one.latest.snapshot, runners: one.latest.runners }) });
      made.set(project, one);
    }
    one.latest = { snapshot, queue, runners };
    if (snapshot.work.release && !one.stages) {
      one.stages = createStageRunner({ clock, state, project, folder: one.folder, env, onEnd, stages: () => one.latest.snapshot.work.release?.stages ?? [] });
    }
    return [one.merger, ...(one.stages ? [one.stages] : [])];
  };
  workersOf.idle = async ({ merges = true } = {}) => {
    await Promise.all([...made.values()].flatMap((one) => [one.stages?.idle(), merges ? one.merger.idle() : null]));
  };
  workersOf.halt = async () => {
    await Promise.all([...made.values()].map((one) => one.merger.halt()));
  };
  return workersOf;
}

/** `path`, when it lies outside the coordinator's root; else it throws: code an attempt wrote never runs where the state is. */
function outsideRoot(root, path) {
  if (!outside(path, root)) throw new Error(`${path} is inside ${root}: the merge checks and reviews must run outside the coordinator's folder`);
  return path;
}

function option(args, name) {
  const values = [];
  for (let i = 0; i < args.length; i += 1) if (args[i] === name && args[i + 1] !== undefined) values.push(args[(i += 1)]);
  return values;
}

/** `runline work coordinator [--root <folder>] [--project <folder>]... [--machine <name>]`. Gives the exit code. */
export async function runCoordinator(args, io) {
  const { print, complain, cwd = process.cwd(), hostname = osHostname() } = io;
  if (args.some((arg) => arg === '--as' || arg.startsWith('--as='))) {
    await complain('runline work coordinator takes no --as: on a fleet a person approves through their own key. runline work local --as <person> is for one machine, at its keyboard.\n');
    return 2;
  }
  const root = resolve(cwd, option(args, '--root').at(-1) ?? '.');
  const projects = option(args, '--project').map((p) => resolve(cwd, p));
  if (!projects.length) projects.push(cwd);
  let fleet;
  try {
    fleet = await readFleetFile(root);
  } catch (error) {
    await complain(`${error.message}\n`);
    return 1;
  }
  // the fleet names its machines freely: --machine says which one this is, as for runline work machine
  const me = option(args, '--machine').at(-1) ?? nameOf(hostname);
  if (!fleet.coordinator) {
    await complain(`${join(root, FLEET_FILE)} names no coordinator: no work is placed until one machine is named.\n`);
    return 1;
  }
  if (fleet.coordinator !== me) {
    await complain(`the coordinator of this fleet is ${fleet.coordinator}, and this machine is ${me}. Run it there, or name it with --machine ${fleet.coordinator}.\n`);
    return 1;
  }
  const elsewhere = releaseElsewhere(fleet);
  if (elsewhere) {
    await complain(`${join(root, FLEET_FILE)}: release: ${elsewhere}. Nothing was started.\n`);
    return 1;
  }
  // a newer runline installed (src/update/watch.js) ends the loop as Ctrl-C does; bin/runline.js then restarts into it
  return hostCoordinator({ root, projects, machine: me, env: { ...process.env }, complain, signal: io.update?.signal }, async ({ coordinator, signal }) => {
    await print(`coordinator of ${projects.length} project(s) on ${me}, pid ${process.pid}\n`);
    await coordinator.run(signal);
    return 0;
  });
}

/**
 * The start `runline work coordinator` and `runline work local` share: the lock, Ctrl-C (and
 * `signal`), the state, the coordinator and its wake socket. `body` runs with them; after it, a
 * merge under way is given up, not waited for (its suite may take long, and the next start runs it
 * again), the stage commands end, the state closes and the lock is released. Gives `body`'s
 * exit code, or 1 when another coordinator holds the lock.
 * `keyboard`: the person `runline work local --as` names, with its unix user (applyRequests); a fleet coordinator gives none.
 * @param {{ root: string, projects: string[], machine: string, env: Record<string, string>, complain: (text: string) => void | Promise<void>, readProject?: (folder: string) => Promise<object>, keyboard?: { person: string, user: string } | null, signal?: AbortSignal }} options
 * @param {(held: { state: ReturnType<typeof import('./state.js').openState>, coordinator: ReturnType<typeof coordinatorOf>, signal: AbortSignal }) => Promise<number>} body
 */
export async function hostCoordinator({ root, projects, machine, env, complain, readProject, keyboard = null, signal: outer }, body) {
  const { LOCK_FILE, takeLock, Held } = await import('./lock.js');
  let lock;
  try {
    lock = takeLock(join(root, LOCK_FILE), { machine, pid: process.pid, now: Date.now() });
  } catch (error) {
    if (!(error instanceof Held)) throw error;
    await complain(`${error.message}, since ${new Date(error.holder.startedAt).toISOString()}. Nothing was started.\n`);
    return 1;
  }
  const controller = new AbortController();
  const stop = () => controller.abort();
  outer?.addEventListener('abort', stop, { once: true });
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    const { openState } = await import('./state.js');
    const { clock } = await import('./clock.js');
    const state = openState(join(root, STATE_FILE));
    try {
      const coordinator = coordinatorOf({ clock, state, root, projects, machine, env, say: (line) => complain(`${line}\n`), readProject, keyboard });
      // sync and ctl ring this socket when they append what the loop waits for; without it, the loop ticks by its period
      const listener = await listenWake(join(root, WAKE_FILE), coordinator.wake.ring).catch(async (error) => {
        await complain(`the wake socket cannot listen (${error.message}): the loop ticks every ${TICK_MS / 1000} s only\n`);
        return null;
      });
      try {
        return await body({ state, coordinator, signal: controller.signal });
      } finally {
        await listener?.close();
        await coordinator.halt();
        await coordinator.idle();
      }
    } finally {
      state.close();
    }
  } finally {
    outer?.removeEventListener('abort', stop);
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    lock.release();
  }
}
