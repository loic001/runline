import test from 'node:test';
import assert from 'node:assert/strict';
import { diff } from '../../src/core/index.js';
import { demoState } from '../../src/demo/index.js';
import { NOTHING, receive, serverNow, statusOf } from '../../src/web/model/live.js';

const a = await demoState(1_800_000_000_000);
const b = await demoState(1_800_000_000_000, 1_800_000_060_000);
const first = receive(NOTHING, 'state', { schema: 1, rev: 4, pending: ['x'], title: 'harbour', state: a }, 10);

test('a state, then its changes', () => {
  assert.deepEqual([first.state, first.pending, first.title, first.heardAt], [a, ['x'], 'harbour', 10]);
  const next = receive(first, 'change', { schema: 1, rev: 5, pending: [], change: diff(a, b) }, 20);
  assert.deepEqual(next.state, b);
  assert.deepEqual([next.rev, next.pending, next.title, next.heardAt], [5, [], 'harbour', 20]);
});

test('a missed change asks for the state again', () => {
  const missed = receive(first, 'change', { schema: 1, rev: 6, pending: [], change: diff(a, b) }, 20);
  assert.equal(missed.resync, true);
  assert.equal(missed.state, a);
  assert.equal(receive(NOTHING, 'change', { schema: 1, rev: 1, pending: [], change: diff(a, b) }, 20).resync, true);
});

test('another schema says to reload', () => {
  assert.equal(receive(first, 'state', { schema: 2, rev: 1, pending: [], state: a }, 20).reload, true);
  assert.equal(receive(first, 'beat', { schema: 2, now: 1 }, 20).reload, true);
});

test('a beat moves the clock of the server', () => {
  const beat = receive(first, 'beat', { schema: 1, now: 1_800_000_009_000 }, 30);
  assert.deepEqual([beat.serverAt, beat.heardAt], [1_800_000_009_000, 30]);
});

test('status: live only while the server is heard', () => {
  assert.equal(statusOf(NOTHING, 'live', 0), 'opening');
  assert.equal(statusOf(first, 'live', 25_010), 'live');
  assert.equal(statusOf(first, 'live', 25_011), 'late');
  assert.equal(statusOf(first, 'lost', 20), 'lost');
  assert.equal(statusOf(NOTHING, 'locked', 20), 'locked');
  assert.equal(statusOf({ ...first, reload: true }, 'live', 20), 'reload');
});

test('the clock of the server, between two messages', () => {
  assert.equal(serverNow(NOTHING, 500), 500);
  assert.equal(serverNow(first, 1010), 1_800_000_001_000);
});
