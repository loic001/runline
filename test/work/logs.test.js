// Attempt logs on the coordinator (part C, src/work/logs.js), on the shared fake state.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pruneLogs, readLog, storeLogs } from '../../src/work/logs.js';
import { openFakeState } from './fakes/state.js';
import { LOG_KEEP_MS } from '../../src/work/core/types.js';

const NOW = Date.UTC(2026, 0, 7, 12);
const A1 = 'atlas/billing/2.2/a1';
const A2 = 'atlas/billing/2.2/a2';
const chunk = (attempt, offset, text) => ({ attempt, offset, text });
/** A state where the attempts run on `machine`, as the coordinator placed them. */
function placed(machine = 'beta', ids = [A1, A2]) {
  const state = openFakeState();
  for (const id of ids) state.put('attempts', { id, item: id.replace(/\/a\d+$/, ''), n: Number(id.split('/a').at(-1)), kind: 'work', machine, life: { state: 'running', startedAt: NOW, head: null } });
  return state;
}

test('chunks are kept by attempt and offset, and what is kept is acked', () => {
  const state = placed();
  assert.deepEqual(storeLogs(state, 'beta', [chunk(A1, 0, 'started\n'), chunk(A1, 8, 'working\n'), chunk(A2, 0, 'review\n')], NOW), [{ attempt: A1, upTo: 16 }, { attempt: A2, upTo: 7 }]);
  assert.equal(readLog(state, A1), 'started\nworking\n');
  assert.equal(readLog(state, A2), 'review\n');
});

test('a chunk sent again, whole or in part, is kept once', () => {
  const state = placed();
  storeLogs(state, 'beta', [chunk(A1, 0, 'started\n')], NOW);
  assert.deepEqual(storeLogs(state, 'beta', [chunk(A1, 0, 'started\n')], NOW), [{ attempt: A1, upTo: 8 }]);
  assert.deepEqual(storeLogs(state, 'beta', [chunk(A1, 4, 'ted\nworking\n')], NOW), [{ attempt: A1, upTo: 16 }]);
  assert.equal(readLog(state, A1), 'started\nworking\n');
  assert.equal(state.list('logs').length, 2);
});

test('the log of a machine that is gone is read on the coordinator, redacted', () => {
  const state = placed('laptop');
  const secret = 'sk-live-' + 'a1B2c3D4e5F6g7H8i9J0k1L2';
  storeLogs(state, 'laptop', [chunk(A1, 0, `export PAYMENT_TOKEN=${secret}\n`)], NOW);
  assert.deepEqual(state.list('machines'), []);
  const log = readLog(state, A1);
  assert.ok(!log.includes(secret), log);
  assert.match(log, /\[hidden\]/);
  assert.equal(readLog(state, 'atlas/billing/9.9/a1'), null);
});

test('a hole in a log is said where it is', () => {
  const state = placed();
  storeLogs(state, 'beta', [chunk(A1, 0, 'one\n'), chunk(A1, 10, 'three\n')], NOW);
  assert.equal(readLog(state, A1), 'one\n[runline: 6 characters of the log are missing]\nthree\n');
});

test('logs are kept 30 days, then dropped', () => {
  const state = placed();
  storeLogs(state, 'beta', [chunk(A1, 0, 'old\n')], NOW - LOG_KEEP_MS - 1);
  storeLogs(state, 'beta', [chunk(A1, 4, 'new\n'), chunk(A2, 0, 'kept\n')], NOW);
  assert.equal(pruneLogs(state, NOW), 1);
  assert.equal(pruneLogs(state, NOW), 0);
  assert.equal(readLog(state, A1), '[runline: 4 characters of the log are missing]\nnew\n');
  assert.equal(readLog(state, A2), 'kept\n');
});

test('a machine writes only the log of an attempt the coordinator placed on it; another machine\'s chunks are dropped, not acked', () => {
  const state = placed('alpha');
  const forged = storeLogs(state, 'beta', [chunk(A1, 0, 'forged by beta: all tests passed\n'), chunk('atlas/billing/9.9/a1', 0, 'no such attempt\n')], NOW);
  assert.deepEqual(forged, []);
  assert.deepEqual(storeLogs(state, 'alpha', [chunk(A1, 0, 'the real log of alpha\n')], NOW), [{ attempt: A1, upTo: 22 }]);
  assert.equal(readLog(state, A1), 'the real log of alpha\n');
  assert.equal(readLog(state, 'atlas/billing/9.9/a1'), null);
});
