// The coordinator (tasks 3.1, 3.2, 3.5, 3.6) with its machines, in one process: the real state,
// sync and machine agents, fakes for the queue, the attempt policy, pacing and ssh (fleet.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FLEET, GB, SHA, buildQueueOf as PARTS_QUEUE, dump, fleetOf, ordersOf, roomy, snapshotOf } from './fleet.js';
import { fakeClock } from './fakes/clock.js';
import { openState } from '../../src/work/state.js';
import { fakeRepo, tasksMd } from './fakes/repo.js';
import { LOCK_FILE, STATE_FILE, reviewer, runCoordinator } from '../../src/work/coordinator.js';
import { fakeRunner } from './fakes/runner.js';
import { createRunner } from '../../src/work/attempt.js';
import { clock as realClock } from '../../src/work/clock.js';
import { ORDERS } from './fakes/messages.js';
import { takeLock } from '../../src/work/lock.js';
import { readFleet } from '../../src/hosts/config.js';
import { LEASE_MS } from '../../src/work/core/types.js';
import { UNACKNOWLEDGED_SYNCS } from '../../src/work/core/placement.js';
import { highestPresent, numberedName, reserve } from '../../src/work/core/numbers.js';
import { pace } from '../../src/work/core/usage.js';
import { applyRequests, submit } from '../../src/work/ctl.js';

const slots = (by) => ({ ...FLEET, machines: FLEET.machines.map((m) => ({ ...m, slots: by[m.name] ?? 0 })) });
const TWO_CHANGES = () => {
  const snapshot = snapshotOf();
  snapshot.work = { ...snapshot.work, run: [{ change: 'billing', waits: [] }, { change: 'search', waits: [] }] };
  snapshot.tasks = { billing: snapshot.tasks.billing, search: tasksMd([['1. Index', ['1.1 Build the index', false]]]) };
  return snapshot;
};
const attempt = (state, id) => state.get('attempts', id);
const lifeOf = (state, id) => attempt(state, id)?.life.state;
/** The machines report, the coordinator ticks, and the machines take their orders. */
const rounds = async (fleet, n, names) => {
  for (let i = 0; i < n; i += 1) await fleet.round(names);
};

test('ready items go to the roomiest machines, their orders name them, and a tick run again writes nothing', async () => {
  const fleet = fleetOf({ project: TWO_CHANGES, fleet: slots({ alpha: 1, beta: 2, gamma: 1 }) });
  await fleet.round();
  assert.deepEqual(fleet.state.list('attempts').map((a) => [a.id, a.machine, a.life.state]), [
    ['atlas/billing/1.1/a1', 'beta', 'ordered'],
    ['atlas/search/1.1/a1', 'alpha', 'ordered'],
  ]);
  assert.deepEqual(ordersOf(fleet.state, 'beta').run.map((s) => [s.id, s.branch, s.from, s.account]), [['atlas/billing/1.1/a1', 'run/billing/1.1/a1', SHA('1'), 'main']]);
  assert.deepEqual(ordersOf(fleet.state, 'gamma').run, []);
  assert.deepEqual(fleet.state.list('events').map((e) => [e.item, e.state]), [
    ['atlas/billing/1.1', 'running'], ['atlas/billing/1.2', 'waiting'], ['atlas/billing/2.1', 'waiting'], ['atlas/search/1.1', 'running'],
  ]);
  const before = fleet.dump();
  await fleet.coordinator.tick();
  assert.deepEqual(fleet.dump(), before);
});

test('an item whose next attempt cannot be named (number 1000) stops alone: the other items are still placed', async () => {
  const fleet = fleetOf({ project: TWO_CHANGES, fleet: slots({ alpha: 1, beta: 2, gamma: 1 }) });
  // a coordinator that has run (its rebuild mark written), and 999 attempts lost to their machines: no failure counted, the next would be a1000
  fleet.state.put('meta', { name: 'branches', at: 0, items: {} });
  fleet.state.put('attempts', { id: 'atlas/billing/1.1/a999', item: 'atlas/billing/1.1', n: 999, kind: 'work', machine: 'beta', branch: 'run/billing/1.1/a999', from: SHA('1'), orderedAt: 0, pushed: null, life: { state: 'requeued', endedAt: 1, why: 'lost' } });
  await fleet.round();
  assert.deepEqual(fleet.state.list('attempts', (a) => a.life.state === 'ordered').map((a) => a.id), ['atlas/search/1.1/a1']);
  const last = fleet.state.list('events', (e) => e.item === 'atlas/billing/1.1').at(-1);
  assert.equal(last.state, 'stopped');
  assert.match(last.cause, /a1000/);
});

test('an attempt runs, ends done with its pushed head, is acked, and the machine forgets it', async () => {
  const fleet = fleetOf({ fleet: slots({ beta: 1 }) });
  await rounds(fleet, 2);
  const id = 'atlas/billing/1.1/a1';
  assert.deepEqual(fleet.machines.beta.runner.running(), [id]);
  await fleet.round();
  assert.equal(lifeOf(fleet.state, id), 'running');
  fleet.machines.beta.runner.finish(id, { state: 'done', endedAt: fleet.clock.now(), head: SHA('b') });
  await fleet.round();
  assert.deepEqual([lifeOf(fleet.state, id), attempt(fleet.state, id).pushed], ['done', SHA('b')]);
  assert.deepEqual(ordersOf(fleet.state, 'beta').ack.attempts, [id]);
  await fleet.machines.beta.agent.step();
  assert.deepEqual(fleet.machines.beta.runner.report(), []);
  assert.equal(fleet.state.list('events').findLast((e) => e.item === 'atlas/billing/1.1').state, 'merge-queued');
});

test('a fleet whose machines write limits, as fleet.yaml gives them, still places work within them', async () => {
  const { fleet } = readFleet('version: 1\ncoordinator: alpha\naccounts:\n  main: subscription\nmachines:\n  alpha:\n    local: true\n    account: main\n    slots: 0\n  beta:\n    ssh: dev@10.0.0.12\n    root: /srv/atlas\n    account: main\n    slots: 2\n    limits: { load: 28, freeMemory: 16GB, freeDisk: 20% }\n');
  const placed = fleetOf({ fleet });
  await rounds(placed, 2);
  assert.equal(attempt(placed.state, 'atlas/billing/1.1/a1')?.machine, 'beta', 'beta has room: 60 GB free over a 16 GB floor, load 1 of 28');
  const full = fleetOf({ fleet });
  full.machines.beta.metrics.ram = { total: 64 * GB, available: 16.5 * GB, pressure: 'normal' };
  await rounds(full, 2);
  assert.deepEqual(full.state.list('attempts'), [], 'under its 16GB floor plus one attempt, beta takes nothing');
});

test('a machine silent 3 minutes has its item resumed elsewhere from the last pushed commit, and is told to stop when it returns', async () => {
  const fleet = fleetOf({ fleet: slots({ beta: 1, gamma: 1 }) });
  await rounds(fleet, 2);
  const [a1, a2] = ['atlas/billing/1.1/a1', 'atlas/billing/1.1/a2'];
  assert.equal(attempt(fleet.state, a1).machine, 'beta');
  fleet.machines.beta.runner.finish(a1, { state: 'running', startedAt: fleet.clock.now(), head: SHA('a') });
  await fleet.round();
  fleet.machines.beta.transport.cut();
  await fleet.clock.advance(LEASE_MS);
  await fleet.round(['alpha', 'gamma']);
  assert.equal(lifeOf(fleet.state, a1), 'running', 'at 3 minutes the lease still holds');
  await fleet.clock.advance(1_000);
  await fleet.round(['alpha', 'gamma']);
  assert.deepEqual(attempt(fleet.state, a1).life, { state: 'requeued', endedAt: fleet.clock.now(), why: 'lost' });
  await fleet.round(['alpha', 'gamma']);
  assert.deepEqual([attempt(fleet.state, a2).machine, attempt(fleet.state, a2).from, attempt(fleet.state, a2).branch], ['gamma', SHA('a'), 'run/billing/1.1/a2']);
  assert.ok(fleet.state.list('attempts', (a) => a.life.state === 'failed').length === 0, 'a lost attempt counts no failure');

  fleet.machines.beta.transport.mend();
  await fleet.machines.beta.agent.step();
  assert.deepEqual(fleet.machines.beta.runner.report().map((a) => [a.id, a.state, a.why]), [[a1, 'requeued', 'lost']]);
  fleet.machines.beta.runner.finish(a1, { state: 'done', endedAt: fleet.clock.now(), head: SHA('e') });
  await fleet.round();
  assert.equal(lifeOf(fleet.state, a1), 'requeued', 'what the old attempt says now changes nothing: it can never be done, so never merged');
  assert.deepEqual(ordersOf(fleet.state, 'beta').run, []);
});

test('below its memory floor a machine stops its youngest attempt, which is ready again without a failure', async () => {
  const allReady = (input) => {
    const queue = PARTS_QUEUE(input);
    return { ...queue, items: queue.items.map((i) => ({ ...i, wait: null })) };
  };
  const fleet = fleetOf({ fleet: slots({ beta: 3 }), parts: { buildQueue: allReady } });
  await rounds(fleet, 2);
  const ids = ['atlas/billing/1.1/a1', 'atlas/billing/1.2/a1', 'atlas/billing/2.1/a1'];
  ids.forEach((id, i) => fleet.machines.beta.runner.finish(id, { state: 'running', startedAt: 1_000 + [5, 9, 7][i], head: null }));
  fleet.machines.beta.metrics.now = { ...roomy, ram: { ...roomy.ram, available: 5 * GB } };
  await fleet.round();
  assert.deepEqual(ids.map((id) => lifeOf(fleet.state, id)), ['running', 'requeued', 'running']);
  assert.equal(attempt(fleet.state, ids[1]).life.why, 'drain');
  await fleet.machines.beta.agent.step();
  assert.deepEqual(fleet.machines.beta.runner.running(), [ids[0], ids[2]]);
  fleet.machines.beta.metrics.now = roomy;
  await rounds(fleet, 2);
  assert.equal(lifeOf(fleet.state, 'atlas/billing/1.2/a2'), 'ordered', 'the item runs again, as a new attempt');
  assert.equal(fleet.state.list('attempts', (a) => a.life.state === 'failed').length, 0);
});

test('a machine drained by a person finishes its attempts and takes nothing new', async () => {
  const fleet = fleetOf({ project: TWO_CHANGES, fleet: slots({ beta: 2 }) });
  await rounds(fleet, 1);
  assert.equal(fleet.state.list('attempts').length, 2);
  fleet.machines.beta.runner.finish('atlas/search/1.1/a1', { state: 'done', endedAt: 5, head: SHA('d') });
  fleet.state.put('machines', { ...fleet.state.get('machines', 'beta'), drained: { by: 'maya', why: 'maintenance', at: 1 } });
  await rounds(fleet, 3);
  assert.deepEqual(fleet.state.list('attempts').map((a) => [a.id, a.life.state]), [['atlas/billing/1.1/a1', 'running'], ['atlas/search/1.1/a1', 'done']]);
  assert.deepEqual(ordersOf(fleet.state, 'beta').drain, { why: 'maintenance' });
});

test('a machine whose attempts report another account than its own is drained with the reason; that usage is dropped and said', async () => {
  const said = [];
  const fleet = fleetOf({ fleet: slots({ beta: 1 }), say: (line) => said.push(line) });
  await rounds(fleet, 2);
  fleet.machines.beta.runner.usage = () => [
    { attempt: 'atlas/billing/1.1/a1', account: 'spare', at: 10, tokens: null, costUsd: 0.1, window: null, limit: { resetAt: 9999999999000 } },
    { attempt: 'atlas/billing/1.1/a1', account: 'main', at: 11, tokens: null, costUsd: 0.2, window: null, limit: null },
    { attempt: 'atlas/billing/1.1/a1', account: null, at: 12, tokens: null, costUsd: 0.3, window: null, limit: null },
  ];
  await fleet.round();
  assert.match(fleet.state.get('machines', 'beta').drained.why, /account spare/);
  assert.deepEqual(fleet.state.list('usage').map((u) => [u.account, u.costUsd]), [['main', 0.2], [null, 0.3]], 'only the machine\'s own account is kept');
  assert.deepEqual(said, ['beta reported 1 usage sample for the account spare, not its own main: dropped']);
  await fleet.round();
  assert.equal(fleet.state.list('usage').length, 2, 'a sample sent again is kept once');
});

test('a crash at any write of a tick converges, on the next tick, to the state one clean tick gives', async () => {
  const prepare = async (state) => {
    const fleet = fleetOf({ project: TWO_CHANGES, fleet: slots({ alpha: 1, beta: 2, gamma: 1 }), state });
    await rounds(fleet, 2);
    fleet.machines.beta.runner.finish('atlas/billing/1.1/a1', { state: 'done', endedAt: 7, head: SHA('b') });
    fleet.machines.beta.runner.usage = () => [{ attempt: 'atlas/billing/1.1/a1', account: 'main', at: 9, tokens: null, costUsd: 0.2, window: null, limit: null }];
    fleet.machines.beta.runner.logs = () => [{ attempt: 'atlas/billing/1.1/a1', offset: 0, text: 'done\n' }];
    for (const name of ['alpha', 'beta', 'gamma']) await fleet.machines[name].agent.step();
    return fleet;
  };
  const clean = await prepare();
  await clean.coordinator.tick();
  const want = clean.dump();
  let k = 1;
  for (; ; k += 1) {
    const crashing = crashAt(k);
    const fleet = await prepare(crashing);
    crashing.arm();
    const crashed = await fleet.coordinator.tick().then(() => false, (error) => /crash at write/.test(error.message) || Promise.reject(error));
    crashing.disarm();
    if (!crashed) break;
    await fleet.coordinator.tick();
    assert.deepEqual(fleet.dump(), want, `a crash at write ${k}`);
  }
  assert.ok(k - 1 >= 10, `the tick made ${k - 1} writes, each crashed once`);
});

test('after a restart the coordinator keeps the attempts whose machines report them, and loses no machine for its own absence', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'runline-restart-')), 'state.db');
  const clock = fakeClock();
  const first = fleetOf({ path, clock, fleet: slots({ beta: 1 }) });
  await rounds(first, 3);
  const id = 'atlas/billing/1.1/a1';
  assert.equal(lifeOf(first.state, id), 'running');
  first.state.close();
  await clock.advance(10 * 60_000);
  const again = fleetOf({ path, clock, fleet: slots({ beta: 1 }) });
  again.machines.beta.runner = first.machines.beta.runner;
  await again.coordinator.tick();
  assert.equal(lifeOf(again.state, id), 'running');
  assert.equal(again.state.list('attempts').length, 1);
  again.state.close();
});

test('a deleted state is rebuilt from the attempt branches of the store and the reports of the machines', async () => {
  const repo = fakeRepo();
  repo.write({ 'work.txt': 'a1\n' });
  const a1 = repo.commit('a1', 'run/billing/1.1/a1');
  repo.write({ 'work.txt': 'a2\n' });
  const a2 = repo.commit('a2', 'run/billing/1.1/a2');
  repo.git('push', '-q', 'origin', 'run/billing/1.1/a1', 'run/billing/1.1/a2');
  const project = () => snapshotOf({ folder: repo.folder, remote: repo.remote });
  const fleet = fleetOf({ fleet: slots({ beta: 1, gamma: 1 }), project, branches: null });
  const beta = fleet.machines.beta.runner;
  for (const [id, head] of [['atlas/billing/1.1/a1', a1], ['atlas/billing/1.1/a2', a2]]) {
    beta.started.add(id);
    beta.finish(id, { state: 'running', startedAt: 3, head });
  }
  await fleet.round();
  assert.deepEqual(fleet.state.get('meta', 'branches').items, { 'atlas/billing/1.1': { n: 2, head: a2 } });
  assert.deepEqual(fleet.state.list('attempts').map((a) => [a.id, a.machine, a.life.state, a.pushed]), [['atlas/billing/1.1/a2', 'beta', 'running', a2]]);
  const orders = ordersOf(fleet.state, 'beta');
  assert.deepEqual([orders.run.map((s) => s.id), orders.stop], [['atlas/billing/1.1/a2'], [{ attempt: 'atlas/billing/1.1/a1', why: 'lost' }]]);
  await fleet.machines.beta.agent.step();
  assert.deepEqual(beta.running(), ['atlas/billing/1.1/a2']);
  assert.deepEqual(ordersOf(fleet.state, 'gamma').run, [], 'nothing runs twice');
});

test('a deleted state gets back the merges of the integration branch, so the release of a merged commit goes on', async () => {
  const repo = fakeRepo();
  repo.write({ 'work.txt': 'a1\n' });
  const head = repo.commit('a1', 'run/billing/1.1/a1');
  repo.git('push', '-q', 'origin', 'run/billing/1.1/a1');
  repo.git('checkout', '-q', repo.integration);
  repo.git('-c', 'user.name=runline', '-c', 'user.email=runline@localhost', 'merge', '-q', '--no-ff', '-m', 'Merge atlas/billing/1.1 (atlas/billing/1.1/a1)', head);
  const merged = repo.head();
  repo.git('push', '-q', 'origin', repo.integration);
  const project = () => snapshotOf({ folder: repo.folder, remote: repo.remote, head: merged });
  const fleet = fleetOf({ fleet: slots({}), project, branches: null });
  await fleet.round();
  const [row] = fleet.state.list('merges');
  assert.deepEqual([row.project, row.item, row.attempt, row.life.state, row.life.commit], ['atlas', 'atlas/billing/1.1', 'atlas/billing/1.1/a1', 'merged', merged]);
  assert.ok(row.life.at < fleet.clock.now(), 'merged before the rebuild, on the coordinator\'s clock');
});

test('a deleted state holds again the numbers the adopted attempt\'s branch adds, and a new item gets the next one', async () => {
  const repo = fakeRepo({ files: { 'db/migrations/0001_init.sql': '-- init\n' } });
  repo.write({ 'db/migrations/0002_accounts.sql': '-- accounts\n' });
  const a1 = repo.commit('1.1', 'run/billing/1.1/a1');
  repo.git('push', '-q', 'origin', 'run/billing/1.1/a1');
  repo.git('checkout', '-q', repo.integration);
  repo.git('fetch', '-q', 'origin');
  const numbered = { migrations: { folder: 'db/migrations', name: 'NNNN_*.sql' } };
  const project = () => {
    const snapshot = snapshotOf({ folder: repo.folder, remote: repo.remote, head: repo.head(`origin/${repo.integration}`) });
    return { ...snapshot, numberedFiles: { migrations: ['0001_init.sql'] }, work: { ...snapshot.work, numbered } };
  };
  const item = (task, rank) => ({ id: `atlas/billing/${task}`, project: 'atlas', change: 'billing', task, group: task[0], title: task, folders: [], numbered: ['migrations'], rank, wait: null });
  const buildQueue = () => ({ project: 'atlas', items: [item('1.1', 0), item('2.1', 1)], persons: [], refused: [] });
  const fleet = fleetOf({ fleet: slots({ beta: 2 }), project, branches: null, parts: { buildQueue, reserve, highestPresent, numberedName } });
  const beta = fleet.machines.beta.runner;
  beta.started.add('atlas/billing/1.1/a1');
  beta.finish('atlas/billing/1.1/a1', { state: 'running', startedAt: 3, head: a1 });
  await fleet.round();
  assert.deepEqual(fleet.state.list('reservations').map((r) => [r.item, r.number, r.state]), [['atlas/billing/1.1', 2, 'held'], ['atlas/billing/2.1', 3, 'held']]);
  const numbersOf = (id) => ordersOf(fleet.state, 'beta').run.find((s) => s.id === id).numbers.map((n) => n.number);
  assert.deepEqual([numbersOf('atlas/billing/1.1/a1'), numbersOf('atlas/billing/2.1/a1')], [[2], [3]]);
});

test('a deleted state gets back a run per stage, from its branch, checked again and not deployed again', async () => {
  const repo = fakeRepo();
  const first = repo.head();
  repo.write({ 'b.txt': 'b\n' });
  const second = repo.commit('second', repo.integration);
  repo.git('push', '-q', 'origin', `${second}:refs/heads/env/development`, `${first}:refs/heads/env/production`, repo.integration);
  repo.git('fetch', '-q', 'origin');
  const stages = ['development', 'staging', 'production'].map((name) => ({ name, from: name === 'development' ? 'merges' : null, deploy: { kind: 'branch' }, check: 'true', approve: [], rollback: null, soakMs: 0 }));
  const project = () => {
    const snapshot = snapshotOf({ folder: repo.folder, remote: repo.remote, head: second });
    return { ...snapshot, work: { ...snapshot.work, release: { stages } } };
  };
  const fleet = fleetOf({ fleet: slots({}), project, branches: null });
  await fleet.round();
  assert.deepEqual(fleet.state.list('stageRuns').map((r) => [r.id, r.commit, r.life.state]), [['atlas/development/1', second, 'checking'], ['atlas/production/1', first, 'checking']]);
  assert.ok(fleet.state.list('events', (e) => e.stage === 'production' && e.state === 'checking').length === 1, 'the record says where the run came from');
});

test('a second coordinator exits naming the holder of the lock, and changes nothing', async () => {
  const root = mkdtempSync(join(tmpdir(), 'runline-second-'));
  mkdirSync(join(root, '.runline'));
  writeFileSync(join(root, '.runline/fleet.yaml'), 'version: 1\ncoordinator: alpha\naccounts:\n  main: subscription\nmachines:\n  alpha:\n    local: true\n    account: main\n    slots: 2\n');
  const held = takeLock(join(root, LOCK_FILE), { machine: 'alpha', pid: process.ppid, now: Date.UTC(2026, 0, 5, 9) });
  const said = [];
  const code = await runCoordinator(['--root', root], { print: (t) => said.push(t), complain: (t) => said.push(t), cwd: root, hostname: 'alpha' });
  assert.equal(code, 1);
  assert.match(said.join(''), new RegExp(`another coordinator holds the lock: alpha, pid ${process.ppid}, since 2026-01-05T09:00:00.000Z`));
  assert.equal(existsSync(join(root, STATE_FILE)), false);
  held.release();
  rmSync(root, { recursive: true });
});

test('a fleet coordinator never takes --as: a person is counted through their key only', async () => {
  const root = mkdtempSync(join(tmpdir(), 'runline-as-'));
  const said = [];
  const code = await runCoordinator(['--root', root, '--as', 'maya'], { print: (t) => said.push(t), complain: (t) => said.push(t), cwd: root, hostname: 'alpha' });
  assert.deepEqual([code, said.join('')], [2, 'runline work coordinator takes no --as: on a fleet a person approves through their own key. runline work local --as <person> is for one machine, at its keyboard.\n']);
  rmSync(root, { recursive: true });
});

test('a fleet whose release machine is not the coordinator is refused at start, with what to change, and nothing is written', async () => {
  const root = mkdtempSync(join(tmpdir(), 'runline-release-'));
  mkdirSync(join(root, '.runline'));
  writeFileSync(join(root, '.runline/fleet.yaml'), 'version: 1\ncoordinator: alpha\nrelease: beta\naccounts:\n  main: subscription\nmachines:\n  alpha:\n    local: true\n    account: main\n    slots: 2\n  beta:\n    ssh: dev@10.0.0.12\n    root: /srv/work\n');
  const said = [];
  const code = await runCoordinator(['--root', root], { print: (t) => said.push(t), complain: (t) => said.push(t), cwd: root, hostname: 'alpha' });
  assert.equal(code, 1);
  assert.match(said.join(''), /release: is beta, not the coordinator alpha: the deploy and check commands run in the coordinator's process, and no other machine runs them yet\. Remove release, or name alpha/);
  assert.equal(existsSync(join(root, STATE_FILE)), false);
  assert.equal(existsSync(join(root, LOCK_FILE)), false);
  rmSync(root, { recursive: true });
});

test('the coordinator is told its machine with --machine, as a machine is, when the host name is not the fleet\'s name', async () => {
  const root = mkdtempSync(join(tmpdir(), 'runline-named-'));
  mkdirSync(join(root, '.runline'));
  writeFileSync(join(root, '.runline/fleet.yaml'), 'version: 1\ncoordinator: alpha\naccounts:\n  main: subscription\nmachines:\n  alpha:\n    local: true\n    account: main\n    slots: 2\n');
  // the lock is held, so a coordinator that knows it is alpha stops there, having started nothing
  const held = takeLock(join(root, LOCK_FILE), { machine: 'alpha', pid: process.ppid, now: Date.UTC(2026, 0, 5, 9) });
  const run = async (args) => {
    const said = [];
    return { code: await runCoordinator(['--root', root, ...args], { print: (t) => said.push(t), complain: (t) => said.push(t), cwd: root, hostname: 'workstation.local' }), said: said.join('') };
  };
  const unnamed = await run([]);
  assert.match(unnamed.said, /the coordinator of this fleet is alpha, and this machine is workstation\. Run it there, or name it with --machine alpha/);
  const named = await run(['--machine', 'alpha']);
  assert.match(named.said, /another coordinator holds the lock: alpha/);
  const other = await run(['--machine', 'beta']);
  assert.match(other.said, /the coordinator of this fleet is alpha, and this machine is beta/);
  held.release();
  rmSync(root, { recursive: true });
});

/** A state whose k-th write, once armed, throws as a crash would stop the process there. */
function crashAt(k) {
  const real = openState(':memory:');
  let armed = false;
  let writes = 0;
  const write = (name) => (...args) => {
    if (armed && (writes += 1) === k) throw new Error(`crash at write ${k}`);
    return real[name](...args);
  };
  return {
    ...real,
    put: write('put'), append: write('append'), amend: write('amend'), remove: write('remove'), prune: write('prune'),
    arm: () => {
      armed = true;
    },
    disarm: () => {
      armed = false;
    },
  };
}

test('the merger reviews through the runner on the coordinator, and gets the findings once the review ends', async () => {
  const clock = fakeClock();
  const runner = fakeRunner(clock);
  const spec = { ...ORDERS.run[0], id: 'atlas/billing/2.2/a2', kind: 'review', branch: null };
  const pending = reviewer(runner, () => clock.sleep(2_000))(spec);
  await clock.advance(2_000);
  runner.finish(spec.id, { state: 'reviewed', endedAt: clock.now(), findings: ['the tick is missing'] });
  await clock.advance(2_000);
  assert.deepEqual(await pending, { findings: ['the tick is missing'] });
  // the same review asked again (the merge was undone by a push race) gives its verdict, never waits forever
  const again = reviewer(runner, () => clock.sleep(2_000))(spec);
  const late = clock.advance(2_000).then(() => 'still waiting');
  assert.deepEqual(await Promise.race([again, late.then(() => clock.advance(2_000)).then(() => 'still waiting')]), { findings: ['the tick is missing'] });
  assert.equal(runner.started.size, 1, 'one review run');
});

test('a merge review cut short by the death of the coordinator is asked again under a new id, and gives the new verdict, not a finding', { timeout: 60_000 }, async () => {
  const repo = fakeRepo();
  const folder = mkdtempSync(join(tmpdir(), 'runline-reviews-'));
  const agent = join(import.meta.dirname, 'fakes/agent.mjs');
  const spec = { ...ORDERS.run[0], id: 'atlas/billing/2.1/m1', kind: 'review', branch: null, repo: repo.remote, from: repo.head(), command: `node ${agent}`, tests: { full: 'true', folders: {} }, timeLimitMs: 60_000, removeEnv: [], protect: [], base: null, findings: [] };
  const env = (plan) => ({ PATH: process.env.PATH, FAKE_AGENT: JSON.stringify(plan) });
  const first = createRunner({ clock: realClock, folder, env: env({ sleepMs: 60_000 }) });
  first.start(spec);
  for (let i = 0; i < 200 && !existsSync(join(folder, '.runline/attempts', `${spec.id.replaceAll('/', '_')}`, 'group.pid')); i += 1) await new Promise((r) => setTimeout(r, 25));
  // the coordinator dies here; the next one makes its runner on the same folder and the merger asks the same review again
  const second = createRunner({ clock: realClock, folder, env: env({ stream: ['review: clean'] }) });
  assert.deepEqual(await reviewer(second, () => new Promise((r) => setTimeout(r, 20)))(spec), { findings: [] });
  assert.deepEqual(second.report().map((r) => [r.id, r.state]), [[spec.id, 'requeued'], [`${spec.id}.2`, 'reviewed']]);
});

test('ctl requests are applied each tick with the items in view, and a paused project places nothing', async () => {
  const seen = [];
  const applyRequests = (state, viewAt, now) => {
    seen.push(viewAt(now).items.map((i) => i.id));
    state.put('meta', { name: 'paused:atlas', paused: true, by: 'maya', at: now });
  };
  const fleet = fleetOf({ fleet: slots({ beta: 1 }), parts: { applyRequests } });
  await fleet.round();
  assert.deepEqual(seen[0], ['atlas/billing/1.1', 'atlas/billing/1.2', 'atlas/billing/2.1']);
  assert.deepEqual(fleet.state.list('attempts'), []);
  assert.equal(fleet.state.list('events').find((e) => e.item === 'atlas/billing/1.1').state, 'ready');
});

test('the record says why a ready item was not started at each tick, and the slots each machine had', async () => {
  const fleet = fleetOf({ project: TWO_CHANGES, fleet: slots({ beta: 1 }) });
  await fleet.round();
  const ready = fleet.state.list('events').filter((e) => e.state === 'ready').map((e) => [e.item, e.cause]);
  assert.deepEqual(ready, [['atlas/search/1.1', 'slots']], 'billing 1.1 took the one slot');
  await fleet.round();
  assert.deepEqual(fleet.state.get('meta', 'fleet').history, [{ at: fleet.clock.now(), machines: { alpha: { slots: 0, accounts: { claude: 'main' } }, beta: { slots: 1, accounts: { claude: 'main' } }, gamma: { slots: 0, accounts: { claude: 'main' } } } }], 'written once, while nothing changes');
});

test('a ready item held back by its account pace is recorded as waiting for usage', async () => {
  const fleet = fleetOf({ project: TWO_CHANGES, fleet: slots({ beta: 2 }), parts: { pace: () => ({ kind: 'half', percent: 85, window: 'week' }) } });
  await fleet.round();
  assert.deepEqual(fleet.state.list('events').filter((e) => e.state === 'ready').map((e) => [e.item, e.cause]), [['atlas/search/1.1', 'usage']]);
});

test('ctl unpause clears the usage pause of an account: its machines take work again, and a later limit pauses again', async () => {
  const fleet = fleetOf({ fleet: slots({ beta: 1 }), parts: { pace, applyRequests } });
  await rounds(fleet, 2);
  const limit = (at) => [{ attempt: 'atlas/billing/1.1/a1', account: 'main', at, tokens: null, costUsd: null, window: null, limit: { resetAt: at + 3_600_000 } }];
  fleet.machines.beta.runner.usage = () => limit(fleet.clock.now());
  await rounds(fleet, 3);
  const liveOnBeta = () => fleet.state.list('attempts', (a) => a.machine === 'beta' && ['ordered', 'running'].includes(a.life.state));
  assert.equal(liveOnBeta().length, 0, 'paused: nothing runs on beta');
  submit(fleet.state, { caller: { kind: 'person', name: 'maya' }, verb: 'unpause', args: { account: 'main' } }, fleet.clock.now());
  fleet.machines.beta.runner.usage = () => [];
  await rounds(fleet, 3);
  assert.equal(fleet.state.list('requests').at(-1).life.result, 'the usage pause of main is cleared: its machines take work until the next limit');
  assert.equal(liveOnBeta().length, 1, 'beta takes work again');
});

test('an ordered attempt its machine never acknowledges is requeued after a few syncs, with no failure', async () => {
  // orders the machine refuses whole: rules larger than an order carries
  const big = () => ({ ...snapshotOf(), rules: 'r'.repeat(70_000) });
  const fleet = fleetOf({ project: big, fleet: slots({ beta: 1 }) });
  await rounds(fleet, 2);
  const a1 = 'atlas/billing/1.1/a1';
  assert.equal(lifeOf(fleet.state, a1), 'ordered');
  await rounds(fleet, UNACKNOWLEDGED_SYNCS + 1);
  assert.deepEqual(attempt(fleet.state, a1).life.state, 'requeued');
  assert.equal(attempt(fleet.state, a1).life.why, 'lost');
  assert.ok(!fleet.state.list('attempts').some((a) => a.life.state === 'failed'), 'no failure counted');
});

test('the coordinator reads the end of an attempt on its own clock, whatever time the machine says', async () => {
  const fleet = fleetOf({ fleet: slots({ beta: 1 }) });
  await rounds(fleet, 2);
  fleet.machines.beta.runner.finish('atlas/billing/1.1/a1', { state: 'done', endedAt: 7, head: SHA('b') });
  await rounds(fleet, 2);
  const row = attempt(fleet.state, 'atlas/billing/1.1/a1');
  assert.equal(row.life.endedAt, 7, 'what the machine said is kept');
  const applied = fleet.state.list('inbox').find((r) => r.line.includes('"state":"done"'));
  assert.equal(row.endSeenAt, applied.at);
});

// ---------------------------------------------------------------- react at once

test('the loop ticks at once when its wake rings, and every period when nothing does', async () => {
  const { createWake } = await import('../../src/work/wake.js');
  const { createCoordinator, TICK_MS } = await import('../../src/work/coordinator.js');
  const clock = fakeClock();
  const wake = createWake(clock);
  const steps = [];
  const coordinator = createCoordinator({
    clock, state: openState(':memory:'), root: '/fixtures', projects: [], machine: 'alpha', wake,
    fleet: async () => FLEET, workers: [{ step: async (now) => { steps.push(now); } }],
  });
  const stop = new AbortController();
  const running = coordinator.run(stop.signal);
  const ticks = async (n) => {
    for (let i = 0; i < 50 && steps.length < n; i += 1) await new Promise((resolve) => setImmediate(resolve));
    return steps.length;
  };
  assert.equal(await ticks(1), 1);
  wake.ring('sync');
  assert.equal(await ticks(2), 2, 'a ring: the next tick comes without the clock moving');
  assert.deepEqual(new Set(steps).size, 1, 'both at the same instant');
  assert.equal(await ticks(3), 2, 'no ring: it waits');
  await clock.advance(TICK_MS);
  assert.equal(await ticks(3), 3, 'the period stays the fallback');
  stop.abort();
  await running;
});

test('a machine silent past the lease is alerted once, and its first sync after says it is back', async () => {
  const sent = [];
  const { createAlerts } = await import('../../src/work/alert.js');
  const fleet = fleetOf({ alerts: createAlerts({ now: () => 0, send: async (title) => sent.push(title) }) });
  await fleet.round();
  await fleet.clock.advance(LEASE_MS + 1_000);
  await fleet.round(['alpha', 'gamma']);
  await fleet.round(['alpha', 'gamma']);
  await fleet.round();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(sent, ['runline: beta does not answer', 'runline: beta answers again']);
});
