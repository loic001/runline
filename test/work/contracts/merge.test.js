// Merge order (part D, core/merge-order.js nextMerges) as the merger and the release (part E) rely on.
import assert from 'node:assert/strict';
import { contract, deepFreeze, SHA } from './harness.js';
import { fakeNextMerges } from '../fakes/cores.js';

const IMPLEMENTATIONS = [
  ['fake', () => fakeNextMerges],
  ['real', async () => (await import('../../../src/work/core/merge-order.js')).nextMerges],
];
const item = (task, rank) => ({ id: `atlas/billing/${task}`, project: 'atlas', change: 'billing', task, group: '2', title: task, folders: [], numbered: [], rank, wait: null });
const done = (task) => ({ id: `atlas/billing/${task}/a1`, item: `atlas/billing/${task}`, n: 1, kind: 'work', machine: 'beta', branch: `run/billing/${task}/a1`, from: SHA('a'), orderedAt: 1, life: { state: 'done', endedAt: 2, head: SHA('b') } });
const ready = (task, rank) => ({ item: item(task, rank), attempt: done(task), touched: [] });

contract('the lowest rank merges first', IMPLEMENTATIONS, (nextMerges) => {
  const view = deepFreeze({ project: 'atlas', merges: [], ready: [ready('2.3', 3), ready('2.1', 1)], running: [] });
  assert.deepEqual(nextMerges(view), [{ item: 'atlas/billing/2.1', attempt: 'atlas/billing/2.1/a1' }]);
  assert.deepEqual(nextMerges(view), nextMerges(view));
});

contract('one merge at a time per project', IMPLEMENTATIONS, (nextMerges) => {
  const merging = { project: 'atlas', item: 'atlas/billing/1.1', attempt: 'atlas/billing/1.1/a1', life: { state: 'merging', startedAt: 1 } };
  assert.deepEqual(nextMerges(deepFreeze({ project: 'atlas', merges: [merging], ready: [ready('2.1', 1)], running: [] })), []);
  assert.deepEqual(nextMerges(deepFreeze({ project: 'atlas', merges: [], ready: [], running: [] })), []);
});
