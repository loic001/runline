import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { patch } from '../src/core/index.js';
import { createBoard } from '../src/server/board.js';

const NOW = 1_800_000_000_000;
const source = (id, read, more = {}) => ({ id, label: id, detect: () => true, read: async (c) => ({ schema: 1, source: { id, label: id, status: 'ok', readAt: c.now() }, ...(await read(c)) }), ...more });
const until = async (check) => {
  for (let i = 0; i < 400 && !check(); i += 1) await sleep(5);
  assert.ok(check(), 'waited for nothing');
};
function setup(t, adapters, options) {
  const ctx = { root: '/', home: '/', now: () => NOW };
  const board = createBoard(adapters, ctx, { every: 5, tick: 5, grace: 20, ...options });
  const got = [];
  const stop = board.subscribe((m) => got.push(m));
  t.after(() => board.close());
  return { board, got, stop };
}

test('the first message is the whole state, with what is not read yet', (t) => {
  const { got } = setup(t, [source('acme', () => ({}))]);
  assert.deepEqual([got.length, got[0].schema, got[0].rev, got[0].pending], [1, 1, 0, ['acme']]);
  assert.deepEqual(got[0].state.sources, []);
});

test('the next ones are changes that lead from one state to the next', async (t) => {
  let done = false;
  const { board, got } = setup(t, [source('acme', () => ({ plans: [{ id: 'acme:p', title: 'p' }], tasks: [{ id: 'acme:t', planId: 'acme:p', title: 't', done }] }))]);
  await until(() => got.length > 1);
  done = true;
  await until(() => board.current().state.plans[0]?.done === 1);
  board.close();
  let state = got[0].state;
  for (const [i, m] of got.slice(1).entries()) {
    assert.equal(m.rev, i + 1);
    assert.ok(m.change);
    state = patch(state, m.change);
  }
  assert.deepEqual(state, board.current().state);
  assert.deepEqual(got.at(-1).pending, []);
});

test('nothing is sent when nothing changed', async (t) => {
  let reads = 0;
  const { got } = setup(t, [source('acme', () => { reads += 1; return {}; })]);
  await until(() => reads > 5);
  assert.equal(got.length, 2);
});

test('a state that only time changes is sent too', async (t) => {
  let now = NOW;
  const read = () => ({ agents: [{ id: 'acme:a', label: 'a' }], attempts: [{ id: 'acme:t', agentId: 'acme:a', startedAt: NOW - 5, lastSignAt: NOW }] });
  const adapter = { ...source('acme', read), read: async () => ({ schema: 1, source: { id: 'acme', label: 'a', status: 'ok', readAt: NOW }, ...read() }) };
  const board = createBoard([adapter], { root: '/', home: '/', now: () => now }, { every: 1e6, tick: 5 });
  t.after(() => board.close());
  board.subscribe(() => {});
  await until(() => board.current().state.agents[0]?.state === 'running');
  now += 10 * 60_000;
  await until(() => board.current().state.agents[0].state === 'quiet');
});

test('a slow or failing source delays and changes no other', async (t) => {
  const { board } = setup(t, [
    source('slow', () => new Promise(() => {})),
    source('bad', () => { throw new Error('boom'); }),
    source('good', () => ({ plans: [{ id: 'good:p', title: 'p' }] })),
  ], { timeoutMs: 1000 });
  await until(() => board.current().state.sources.length === 2);
  assert.deepEqual(board.current().state.sources.map((s) => [s.id, s.status]), [['bad', 'error'], ['good', 'ok']]);
  assert.deepEqual(board.current().pending, ['slow']);
});

test('a source that fails later keeps its last good data, however often it fails', async (t) => {
  let reads = 0;
  const { board } = setup(t, [source('acme', () => {
    reads += 1;
    if (reads > 1) throw new Error('boom');
    return { plans: [{ id: 'acme:p', title: 'p' }] };
  })]);
  await until(() => reads > 4 && board.current().state.sources[0]?.status === 'error');
  assert.equal(board.current().state.plans.length, 1);
});

test('a costly source is read less often', async (t) => {
  let cheap = 0;
  let costly = 0;
  setup(t, [source('cheap', () => { cheap += 1; return {}; }), source('costly', async () => { costly += 1; await sleep(30); return {}; })]);
  await until(() => cheap > 20);
  assert.ok(costly <= 2, `${costly} reads`);
});

test('a source that watches is read again at once, and told to stop', async (t) => {
  let change;
  let stopped = 0;
  let reads = 0;
  const { board } = setup(t, [source('acme', () => { reads += 1; return {}; }, { watch: (c, onChange) => { change = onChange; return () => { stopped += 1; }; } })], { every: 1e6 });
  await until(() => reads === 1);
  change();
  await until(() => reads === 2);
  board.close();
  assert.equal(stopped, 1);
  change();
  await sleep(20);
  assert.equal(reads, 2);
});

test('a watch that throws leaves the source read in turns', async (t) => {
  let reads = 0;
  setup(t, [source('acme', () => { reads += 1; return {}; }, { watch: () => { throw new Error('boom'); } })]);
  await until(() => reads > 2);
});

test('when nobody looks, nothing is read, and the next one starts from nothing old', async (t) => {
  let reads = 0;
  const { board, stop } = setup(t, [source('acme', () => { reads += 1; return { plans: [{ id: 'acme:p', title: 'p' }] }; })]);
  await until(() => board.current().state.plans.length === 1);
  stop();
  stop();
  await sleep(60);
  const before = reads;
  await sleep(40);
  assert.equal(reads, before);
  const again = [];
  board.subscribe((m) => again.push(m));
  assert.deepEqual([again[0].state.plans, again[0].pending], [[], ['acme']]);
  await until(() => board.current().state.plans.length === 1);
});

test('someone who comes back soon goes on being told', async (t) => {
  let reads = 0;
  const { board, stop } = setup(t, [source('acme', () => { reads += 1; return {}; })]);
  await until(() => reads > 0);
  stop();
  board.subscribe(() => {});
  await sleep(60);
  const before = reads;
  await until(() => reads > before);
});

test('someone who comes back soon finds the state as it was', async (t) => {
  const { board, stop } = setup(t, [source('acme', () => ({ plans: [{ id: 'acme:p', title: 'p' }] }))], { grace: 10_000 });
  await until(() => board.current().state.plans.length === 1);
  stop();
  board.subscribe((m) => assert.equal(m.state?.plans.length ?? 1, 1));
});

test('a source is told as soon as it is read, without waiting for the tick, and several in one message', async (t) => {
  const { got } = setup(t, [source('a', () => ({})), source('b', () => ({})), source('slow', () => new Promise(() => {}))], { every: 1e6, tick: 1e6 });
  await until(() => got.length > 1);
  await sleep(100);
  assert.deepEqual([got.length, got[1].pending], [2, ['slow']]);
});
