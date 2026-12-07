import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { HISTORY } from '../src/core/machines.js';
import { readHosts } from '../src/hosts/config.js';
import { createFleet } from '../src/hosts/fleet.js';
import { createBoard } from '../src/server/board.js';

const NOW = 1_800_000_000_000;
const hosts = readHosts([
  { name: 'mac', local: true },
  { name: 'forge', ssh: 'ubuntu@forge', root: '/srv/app', runline: '/srv/runline/bin/runline.js', every: 5 },
], 'x');
const metrics = (load) => ({ hostname: 'h', cores: 4, load: [load, load, load], cpu: 0.5, ram: { total: 100, available: 60 }, readAt: NOW });
const until = async (check, what = 'nothing') => {
  for (let i = 0; i < 400 && !check(); i += 1) await sleep(5);
  assert.ok(check(), `waited for ${what}`);
};

/** A fleet whose readings are fakes; `answers` plays what forge says, in turn. */
function fleetOf(t, answers, more = {}) {
  let clock = NOW;
  const asked = [];
  const fleet = createFleet({
    hosts, root: '/', now: () => clock, localEvery: 3,
    read: async () => ({ times: null, metrics: metrics(1) }),
    ask: async (host, { now }) => {
      asked.push({ host: host.name, at: now() });
      const next = answers.length > 1 ? answers.shift() : answers[0];
      if (next instanceof Error) throw next;
      return { metrics: metrics(next), snapshots: [], sentAt: now(), gotAt: now() };
    },
    ...more,
  });
  t.after(() => fleet.stop());
  return { fleet, asked, tick: (ms) => { clock += ms; }, forge: () => fleet.machines().find((m) => m.name === 'forge') };
}

test('every machine is listed from the start, in the order of the file, before it answers', () => {
  const { fleet } = fleetOf({ after() {} }, [1]);
  assert.deepEqual(fleet.machines().map((m) => [m.name, m.rank, m.local, m.look]), [['mac', 0, true, 'reading'], ['forge', 1, false, 'reading']]);
  assert.equal(fleet.localName, 'mac');
});

test('readings are kept as a short history, 60 at most', async (t) => {
  const { fleet } = fleetOf(t, [1]);
  fleet.start(() => {});
  const mac = () => fleet.machines().find((m) => m.name === 'mac');
  await until(() => mac().history.length === HISTORY && mac().look === 'ok', '60 readings');
  await sleep(30);
  assert.equal(mac().history.length, HISTORY);
  assert.deepEqual(mac().history[0], { readAt: NOW, cpu: 0.5, ram: 0.4, load: 0.25 });
});

test('a machine that stops answering stays, unreachable since its first failure, with its last state', async (t) => {
  const { fleet, tick, forge } = fleetOf(t, [5, new Error('ssh failed: timed out'), new Error('ssh failed: timed out'), 5], { slowest: 20, second: 1 });
  const changed = [];
  fleet.start(() => changed.push(1));
  await until(() => forge().metrics !== null, 'a first answer');
  assert.equal(forge().look, 'busy'); // load 5 on 4 cores
  tick(1000);
  await until(() => forge().look === 'unreachable', 'a failure');
  const since = forge().downSince;
  assert.equal(forge().error, 'ssh failed: timed out');
  assert.deepEqual(forge().metrics.load, [5, 5, 5]); // the last state stays
  tick(1000);
  await until(() => forge().failures === 2, 'a second failure');
  assert.equal(forge().downSince, since);
  await until(() => forge().look === 'busy', 'the answer again');
  assert.deepEqual([forge().downSince, forge().error, forge().failures], [null, null, 0]);
  assert.ok(changed.length > 3);
});

test('back-off: twice as long after each failure, up to the slowest', async (t) => {
  const { fleet, asked } = fleetOf(t, [new Error('no')], { slowest: 1_000_000 });
  const waits = [];
  const real = globalThis.setTimeout;
  t.mock.method(globalThis, 'setTimeout', (fn, ms) => {
    if (ms >= 5000) waits.push(ms);
    return real(fn, ms >= 5000 ? 0 : ms);
  });
  fleet.start(() => {});
  await until(() => asked.length >= 4, 'four tries');
  fleet.stop();
  assert.deepEqual(waits.slice(0, 3), [10_000, 20_000, 40_000]);
});

test('what comes back after a stop is dropped', async (t) => {
  let answer;
  const fleet = createFleet({ hosts, root: '/', read: async () => ({ times: null, metrics: metrics(1) }), ask: () => new Promise((r) => { answer = r; }) });
  fleet.start(() => {});
  await until(() => answer, 'the question');
  fleet.stop();
  answer({ metrics: metrics(9), snapshots: [], sentAt: NOW, gotAt: NOW });
  await sleep(10);
  assert.equal(fleet.machines().find((m) => m.name === 'forge').metrics, null);
  t.after(() => fleet.stop());
});

test('the board carries the machines and the agents of the others', async (t) => {
  const agent = { schema: 1, source: { id: 'claude', label: 'Claude Code', status: 'ok', readAt: NOW }, agents: [{ id: 'claude:a', label: 'far away' }], attempts: [{ id: 'claude:a.1', agentId: 'claude:a', startedAt: NOW - 1000, lastSignAt: NOW }] };
  const fleet = createFleet({
    hosts, root: '/', now: () => NOW, localEvery: 5,
    read: async () => ({ times: null, metrics: metrics(1) }),
    ask: async () => ({ metrics: metrics(2), snapshots: [agent], sentAt: NOW, gotAt: NOW }),
  });
  const here = { id: 'claude', label: 'Claude Code', detect: () => true, read: async () => ({ ...agent, agents: [{ id: 'claude:a', label: 'right here' }] }) };
  const board = createBoard([here], { root: '/', home: '/', now: () => NOW }, { every: 5, tick: 5, fleet });
  t.after(() => board.close());
  board.subscribe(() => {});
  await until(() => board.current().state.agents.length === 2 && board.current().state.machines.every((m) => m.metrics), 'both machines');
  const { state } = board.current();
  assert.deepEqual(state.agents.map((a) => [a.id, a.label]), [['claude:a', 'right here'], ['forge--claude:a', 'far away']]);
  assert.deepEqual(state.machines.map((m) => [m.name, m.look]), [['mac', 'ok'], ['forge', 'ok']]);
  board.close();
  const before = state.machines.find((m) => m.name === 'mac').lastReadAt;
  await sleep(30);
  assert.equal(board.current().state.machines.find((m) => m.name === 'mac').lastReadAt, before); // nobody looks: nothing is read
});

test('a reading the machine sent with its sync, under a minute old, is shown instead of asking over ssh; an old one is not', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, utimesSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { syncedReading, SYNCED_FRESH_MS } = await import('../src/hosts/fleet.js');
  const root = mkdtempSync(join(tmpdir(), 'runline-synced-'));
  mkdirSync(join(root, '.runline', 'machines'), { recursive: true });
  const file = join(root, '.runline', 'machines', 'beta.json');
  writeFileSync(file, JSON.stringify({ schema: 1, kind: 'machine', now: 1, metrics: { cores: 2 }, snapshots: [] }));
  const at = Date.now();
  assert.deepEqual(syncedReading(root, 'beta', at)?.metrics, { cores: 2 });
  assert.equal(syncedReading(root, 'beta', at + SYNCED_FRESH_MS + 5_000), null, 'too old');
  assert.equal(syncedReading(root, 'gamma', at), null, 'none sent');
  writeFileSync(file, '{"kind":"not a machine"}');
  utimesSync(file, at / 1000, at / 1000);
  assert.equal(syncedReading(root, 'beta', at), null, 'refused as an ssh answer would be');
});
