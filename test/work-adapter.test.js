// The `work` adapter (task 6.2): reads <root>/.runline/status.json, written by the coordinator,
// and gives the page the work of a fleet. It only reads.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { adapters } from '../src/adapters/index.js';
import { readSource } from '../src/adapter.js';
import { workAdapter } from '../src/adapters/work.js';
import { SCHEMA, merge, readSnapshot } from '../src/core/index.js';
import { testAdapter } from '../src/testing.js';
import { STATUS_STALE_MS } from '../src/work/core/types.js';
import { statusOf } from '../src/work/core/status.js';
import { NOW, workplace } from './places.js';
import { rowsAt } from './work/rows.js';

const { folder, ctx, emptyRoot, home } = workplace(test);
const CANARY = 'sk-test-canary12345678';

const FLEET = 'version: 1\ncoordinator: alpha\naccounts:\n  main: subscription\nmachines:\n  alpha:\n    local: true\n    account: main\n    slots: 2\n  beta:\n    ssh: dev@10.0.0.12\n    root: /srv/atlas\n    account: main\n    slots: 2\n';

/** A folder with the file the coordinator writes (a value, or the text given) and, if asked, a fleet.yaml. */
let count = 0;
function place({ status = null, text = status && JSON.stringify(status), fleet = null } = {}) {
  const root = folder(`place-${count += 1}`);
  mkdirSync(join(root, '.runline'));
  if (text !== null) writeFileSync(join(root, '.runline/status.json'), text);
  if (fleet !== null) writeFileSync(join(root, '.runline/fleet.yaml'), fleet);
  return root;
}
/** The status of the fleet of the tests, written `ago` ms before the clock of the kit. */
const written = (ago = 5_000, change = (s) => s) => change(statusOf(rowsAt(NOW - ago)));
const onAlpha = () => workAdapter({ hostname: () => 'alpha.local' });
const read = (root, adapter = onAlpha()) => adapter.read(ctx(root));

const root = place({ status: written(5_000, (s) => { s.machines[1].drained.why = `its disk is full, ${CANARY}`; return s; }) });
testAdapter(test, onAlpha(), { root, emptyRoot, home, brokenRoot: place({ text: '{ "schema": 1, "kind": "work-st' }), forbidden: [CANARY] });

test('the adapter is one of the adapters, and says what it reads', () => {
  assert.ok(adapters().some((a) => a.id === 'work' && a.label === 'Work'));
});

test('a fresh status gives the page its machines, items and merges, and an agent for each live attempt', async () => {
  const snapshot = await read(root);
  const { source, work, agents, attempts } = snapshot;
  assert.deepEqual([source.id, source.status, source.skipped, source.readAt], ['work', 'ok', 0, NOW]);
  assert.deepEqual([work.answering, work.at, work.coordinator], [true, NOW - 5_000, 'alpha']);
  const [alpha, beta, laptop] = work.machines;
  assert.deepEqual([alpha.name, alpha.slots, alpha.running, alpha.free, alpha.pace, alpha.items, alpha.leases], [
    'alpha', 2, 1, 0, { kind: 'half', percent: 85, window: 'week' }, ['atlas/billing/1.1'],
    [{ attempt: 'atlas/billing/1.1/a2', item: 'atlas/billing/1.1', expiresAt: NOW - 10_000 + 180_000 }],
  ]);
  assert.deepEqual([beta.answering, beta.away, beta.drained.by], [false, 'on battery', 'maya']);
  assert.deepEqual([laptop.slots, laptop.account, laptop.leases], [0, null, []]);
  assert.deepEqual(work.items.map((i) => [i.id, i.state, i.machine, i.attempt, i.failures]), [
    ['atlas/billing/1.1', 'running', 'alpha', 'atlas/billing/1.1/a2', 1], ['atlas/billing/1.2', 'waiting', null, null, 0],
  ]);
  assert.deepEqual(work.merged.map(({ evidence, ...m }) => m), [{ item: 'atlas/billing/0.9', at: NOW - 5_000 - 1_200_000, live: 'development' }]);

  // One agent for the one live attempt, linked to the OpenSpec task by the id the openspec adapter gives it.
  assert.deepEqual(agents, [{ id: 'work:atlas.billing.1.1', label: '1.1 Task 1.1', taskId: 'openspec:billing:1.1', lane: 'billing', machine: 'alpha' }]);
  assert.deepEqual(attempts, [{
    id: 'work:atlas.billing.1.1.a2', agentId: 'work:atlas.billing.1.1', lastSignAt: NOW - 10_000, doing: 'Item atlas/billing/1.1, attempt 2 on alpha',
  }]);
  assert.deepEqual(readSnapshot(snapshot).problems, [], 'every field is one the schema keeps');
});

test('the load each machine told at its last sync reaches the state, cleaned as --json --metrics is', async () => {
  const status = written(5_000, (s) => {
    s.machines[0].metrics = { ...s.machines[0].metrics, cores: 'many', secret: CANARY };
    return s;
  });
  const snapshot = await read(place({ status }));
  const [alpha] = merge([snapshot], { now: NOW }).sources[0].work.machines;
  assert.equal(alpha.lastSyncAt, NOW - 10_000);
  assert.deepEqual([alpha.metrics.load, alpha.metrics.cores, 'secret' in alpha.metrics], [status.machines[0].metrics.load, null, false]);
  assert.doesNotMatch(JSON.stringify(snapshot), new RegExp(CANARY));
});

test('the agent of a live attempt is at work while its machine syncs, and quiet after, never done', async () => {
  const state = merge([await read(root)], { now: NOW });
  assert.deepEqual(state.agents.map((a) => [a.id, a.state, a.machine]), [['work:atlas.billing.1.1', 'running', 'alpha']]);
  const later = merge([await read(root)], { now: NOW + 10 * 60_000 });
  assert.equal(later.agents[0].state, 'quiet', 'a machine that stops syncing leaves its attempt quiet, never done');
  assert.equal(state.sources[0].work.machines.length, 3);
});

test('a status older than 60 seconds says the coordinator is not answering, and shows nobody of the work at work', async () => {
  for (const [ago, answering] of [[STATUS_STALE_MS, true], [STATUS_STALE_MS + 1, false], [10 * 60_000, false]]) {
    const { source, work, agents, attempts } = await read(place({ status: written(ago) }));
    assert.equal(source.status, 'ok', 'a coordinator that does not answer is not a fault of the reading');
    assert.deepEqual([work.answering, work.at, work.coordinator], [answering, NOW - ago, 'alpha']);
    assert.deepEqual([work.machines.length > 0, agents.length, attempts.length], [answering, answering ? 1 : 0, answering ? 1 : 0], `${ago} ms old`);
  }
});

test('a missing status, where fleet.yaml names this machine coordinator, is a coordinator that does not answer', async () => {
  const waiting = place({ fleet: FLEET });
  assert.equal(await onAlpha().detect(ctx(waiting)), true);
  const { source, work, agents } = await read(waiting);
  assert.deepEqual([source.status, work.answering, work.at, work.coordinator, work.machines, work.items, agents], ['ok', false, null, 'alpha', [], [], []]);
  // Another machine is named, no fleet is written, or the file cannot be read: nothing to say.
  assert.equal(await workAdapter({ hostname: () => 'beta' }).detect(ctx(waiting)), false);
  assert.equal(await onAlpha().detect(ctx(place())), false);
  assert.equal(await onAlpha().detect(ctx(place({ fleet: 'coordinator: [' }))), false);
  assert.equal(await onAlpha().detect(ctx(place({ fleet: FLEET.replace('coordinator: alpha\n', '') }))), false);
});

test('a status that is not this one is an error told in words, never a guess', async () => {
  const says = async (root) => (await readSource(onAlpha(), ctx(root))).source;
  for (const [text, why] of [
    ['not json', /not valid JSON/],
    ['[]', /not a status/],
    [JSON.stringify({ ...written(), schema: 2 }), /schema 2/],
    [JSON.stringify({ ...written(), kind: 'other' }), /not a status/],
    [JSON.stringify({ ...written(), at: 'now' }), /not a status/],
  ]) {
    const source = await says(place({ text }));
    assert.deepEqual([source.status, why.test(source.error)], ['error', true], text);
    assert.doesNotMatch(source.error, /\/|place-/, 'no path in the words');
  }
});

test('one entry the schema refuses is counted, and the rest is kept', async () => {
  const status = written(5_000, (s) => { s.items[1].failures = -1; s.machines[0].pace = { kind: 'weird' }; return s; });
  const { source, work, agents } = readSnapshot(await read(place({ status })));
  assert.equal(source.skipped, 2);
  assert.deepEqual([work.items.map((i) => i.id), work.machines.map((m) => m.name), agents.length], [['atlas/billing/1.1'], ['beta', 'laptop'], 1]);
});

test('what is not a work for the schema does not hide the agents of the others', () => {
  const snapshot = { schema: SCHEMA, source: { id: 'x', label: 'X', status: 'ok', readAt: 1 }, work: { answering: 'yes' }, agents: [{ id: 'x:a', label: 'a' }] };
  const state = merge([snapshot], { now: 2 });
  assert.deepEqual([state.agents.length, state.sources[0].skipped, 'work' in state.sources[0]], [1, 1, false]);
});
