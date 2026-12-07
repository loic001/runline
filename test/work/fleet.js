// A whole fleet in one process, for the coordinator's tests: the real state, the real
// coordinator, sync and machine agents, with fakes for the parts of A, C and D and for ssh.
// The queue and the pace are the fakes of test/work/fakes/cores.js, or the real parts when
// RUNLINE_TEST_CORES=real (test/work/real-cores.test.js runs the same tests so).
// Invented project atlas, machines alpha, beta and gamma.
import { encode } from '../../src/work/core/protocol.js';
import { createCoordinator } from '../../src/work/coordinator.js';
import { createMachine } from '../../src/work/machine.js';
import { handleSync } from '../../src/work/sync.js';
import { openState } from '../../src/work/state.js';
import { attemptBranch, attemptId } from '../../src/work/core/types.js';
import { fakeBuildQueue, fakePace } from './fakes/cores.js';
import { buildQueue as realBuildQueue } from '../../src/work/core/queue.js';
import { pace as realPace } from '../../src/work/core/usage.js';
import { fakeClock } from './fakes/clock.js';
import { fakeRunner } from './fakes/runner.js';
import { fakeTransport } from './fakes/ssh.js';
import { tasksMd } from './fakes/repo.js';
import { readWork } from '../../src/work/core/work-file.js';

export const SHA = (c) => c.repeat(40);
export const GB = 1e9;
export const roomy = { cores: 32, load: [1, 1, 1], ram: { total: 64 * GB, available: 60 * GB, pressure: 'normal' }, disk: { total: 1e12, available: 8e11 } };

/** Part C's attempt policy, cut to what placement needs: work, then merge; a requeue or a failure runs again. */
export function fakeNextRun({ attempts, control }) {
  if (control?.kind === 'hold') return { kind: 'wait' };
  const last = attempts.at(-1);
  if (!last || ['requeued', 'failed'].includes(last.life.state)) return { kind: 'run', run: 'work', n: (last?.n ?? 0) + 1, from: last?.life.state === 'requeued' ? last.pushed ?? null : null };
  if (last.life.state === 'done') return { kind: 'merge', attempt: last.id };
  return { kind: 'wait' };
}

export function fakeSpecOf({ item, run, project, numbers, account }) {
  const id = attemptId(item.id, run.n);
  return {
    id, kind: run.run, project: item.project, repo: project.remote, change: item.change, task: item.task, title: item.title,
    branch: run.run === 'review' ? null : attemptBranch(id), from: run.from, folders: item.folders, numbers,
    rules: project.rules, tests: { full: 'npm test', folders: {} }, command: null, timeLimitMs: 7_200_000,
    removeEnv: [], mergeEnv: [], blockHosts: [], protect: ['.runline/'], account,
  };
}

export const fakeWrongAccounts = (machines) => machines.flatMap(({ machine, held, seen }) => seen.filter((s) => s.account && held[s.runner] && s.account !== held[s.runner]).slice(0, 1).map((s) => ({ machine, why: `its attempts report account ${s.account}, ${held[s.runner]} is declared` })));

export function fakeStoreLogs(state, machine, chunks, now) {
  for (const chunk of chunks) state.append('logs', { ...chunk, machine, at: now });
  return chunks.map((c) => ({ attempt: c.attempt, upTo: c.offset + c.text.length }));
}

/** Which queue and pace the fleet runs on: the fakes, or the real parts. */
export const CORES = process.env.RUNLINE_TEST_CORES === 'real' ? 'real' : 'fake';
export const buildQueueOf = CORES === 'real' ? realBuildQueue : fakeBuildQueue;

export const PARTS = {
  buildQueue: buildQueueOf, nextRun: fakeNextRun, specOf: fakeSpecOf, pace: CORES === 'real' ? realPace : fakePace, wrongAccounts: fakeWrongAccounts,
  storeLogs: fakeStoreLogs, pruneLogs: () => 0, applyRequests: () => {},
  reserve: () => [], highestPresent: () => 0, numberedName: (pattern, n) => pattern.replace(/N+/, (ns) => String(n).padStart(ns.length, '0')),
};

export const ATLAS_TASKS = tasksMd([['1. Store', ['1.1 Make the table', false], ['1.2 Fill the table', false]], ['2. Search', ['2.1 Index it', false]]]);

/** The work file of atlas, as the real reader gives it. */
const ATLAS_WORK = readWork('version: 1\nproject: atlas\nintegration: integ/main\nrun: [billing]\ntests: { full: npm test }\n').work;

export function snapshotOf({ tasks = ATLAS_TASKS, head = SHA('1'), remote = '/fixtures/atlas.git', folder = '/fixtures/atlas' } = {}) {
  return {
    folder, remote, integrationHead: head, problems: [], numberedFiles: {}, rules: 'Never deploy.',
    tasks: { billing: tasks },
    work: ATLAS_WORK,
  };
}

export const FLEET = {
  version: 1, coordinator: 'alpha',
  accounts: { main: { kind: 'subscription', monthlyCap: null } },
  machines: ['alpha', 'beta', 'gamma'].map((name) => ({ name, local: name === 'alpha', accounts: ['main'], slots: 1, work: true, limits: { load: null, freeMemory: null, freeDisk: null }, only: [] })),
};

/**
 * @param {{ path?: string, state?: object, clock?: object, project?: () => object, fleet?: object, parts?: object, branches?: object[] | null, workers?: object[], writeStatus?: (rows: object) => Promise<void> }} [options]  branches null: listed from the project's remote
 */
export function fleetOf({ path = ':memory:', state = openState(path), clock = fakeClock(), project = () => snapshotOf(), fleet = FLEET, parts = {}, branches = [], workers = [], writeStatus, say, alerts } = {}) {
  const coordinator = createCoordinator({
    clock, state, root: '/fixtures', projects: ['/fixtures/atlas'], machine: 'alpha', workers, writeStatus, ...(say && { say }), ...(alerts && { alerts }),
    readProject: async () => project(), fleet: async () => fleet, parts: { ...PARTS, ...parts },
    ...(branches && { branchesOf: async () => branches, mergesOf: async () => [] }),
  });
  const machines = {};
  for (const { name } of fleet.machines) {
    const runner = fakeRunner(clock);
    const transport = fakeTransport(name, (machine, line) => handleSync(state, machine, line, clock.now()));
    const metrics = { ...roomy };
    const agent = createMachine({ clock, machine: name, transport, runner, measure: async () => metrics.now ?? metrics, folder: '/unused' });
    machines[name] = { runner, transport, agent, metrics };
  }
  /** Each named machine syncs, then the coordinator ticks: what one round of the fleet does. */
  const round = async (names = Object.keys(machines)) => {
    for (const name of names) await machines[name].agent.step();
    await coordinator.tick();
  };
  return { state, clock, coordinator, machines, round, dump: () => dump(state) };
}

/** Every table, for comparing two states. */
export function dump(state) {
  const tables = ['meta', 'machines', 'attempts', 'controls', 'reservations', 'merges', 'orders', 'events', 'usage', 'logs'];
  return Object.fromEntries(tables.map((t) => [t, state.list(t).map((row) => (t === 'orders' ? { ...JSON.parse(row.line), at: 0 } : row))]));
}

export const ordersOf = (state, machine) => JSON.parse(state.get('orders', machine)?.line ?? 'null');
export const encodeLine = encode;
