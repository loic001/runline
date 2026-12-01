import test from 'node:test';
import assert from 'node:assert/strict';
import { merge } from '../src/core/merge.js';
import { diff, patch } from '../src/core/diff.js';

const NOW = 1_800_000_000_000;
const source = { id: 'x', label: 'X', status: 'ok', readAt: NOW };
const make = (agents, now = NOW) => merge([{
  schema: 1, source,
  agents: agents.map(([id]) => ({ id: `x:${id}`, label: id })),
  attempts: agents.map(([id, startedAt]) => ({ id: `x:t-${id}`, agentId: `x:${id}`, startedAt, lastSignAt: NOW })),
}], { now });
const a = ['a', NOW - 9000];
const b = ['b', NOW - 5000];
const c = ['c', NOW - 7000];

test('nothing changed, nothing to say', () => {
  assert.equal(diff(make([a, b]), make([a, b])), null);
});

test('time passing without a change of state is nothing to say', () => {
  assert.equal(diff(make([a]), make([a], NOW + 1000)), null);
});

test('what is new, changed and gone', () => {
  const change = diff(make([a, b]), make([a, c]));
  assert.equal(change.schema, 1);
  assert.deepEqual(change.set.agents.map((x) => x.id), ['x:c']);
  assert.deepEqual(change.gone.agents, ['x:b']);
  assert.deepEqual(Object.keys(change.set).sort(), ['agents', 'attempts']);
});

test('a state that changes with time is told', () => {
  const change = diff(make([a]), make([a], NOW + 10 * 60_000));
  assert.equal(change.set.agents[0].state, 'quiet');
});

test('patching the older state gives exactly the newer, order included', () => {
  for (const [from, to] of [[[a, b], [a, c, b]], [[], [a]], [[a, b, c], []], [[b], [a, ['b', NOW - 99_000]]]]) {
    const [older, newer] = [make(from), make(to, NOW + 500)];
    assert.deepEqual(patch(older, diff(older, newer)), newer);
  }
});

test('patch changes neither the state nor the diff', () => {
  const [older, newer] = [make([a]), make([a, b])];
  const change = diff(older, newer);
  const before = structuredClone([older, change]);
  patch(older, change);
  assert.deepEqual([older, change], before);
});

test('a message of another schema is refused', () => {
  const older = make([a]);
  assert.throws(() => patch(older, { ...diff(older, make([b])), schema: 2 }), /schema/);
  assert.throws(() => diff(older, { ...make([b]), schema: 2 }), /schema/);
});
