// The run state (part B, src/work/state.js) against the State interface of core/types.js.
// Users: the coordinator, sync, ctl, the merger, the stage runner, logs.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { contract } from './harness.js';
import { openFakeState } from '../fakes/state.js';

const IMPLEMENTATIONS = [
  ['fake', () => openFakeState],
  ['sqlite', async () => {
    const { openState } = await import('../../../src/work/state.js');
    openState(':memory:').close();
    return openState;
  }],
];
const fresh = () => join(mkdtempSync(join(tmpdir(), 'runline-state-')), 'state.db');

contract('a keyed table gives back what was put, as a copy, in key order', IMPLEMENTATIONS, (open) => {
  const state = open(':memory:');
  state.put('attempts', { id: 'atlas/billing/2.2/a1', life: { state: 'ordered' } });
  state.put('attempts', { id: 'atlas/billing/1.1/a1', life: { state: 'ordered' } });
  state.put('attempts', { id: 'atlas/billing/2.2/a1', life: { state: 'running', startedAt: 5, head: null } });
  const got = state.get('attempts', 'atlas/billing/2.2/a1');
  assert.deepEqual(got.life, { state: 'running', startedAt: 5, head: null });
  got.life.state = 'changed';
  assert.equal(state.get('attempts', 'atlas/billing/2.2/a1').life.state, 'running');
  assert.deepEqual(state.list('attempts').map((r) => r.id), ['atlas/billing/1.1/a1', 'atlas/billing/2.2/a1']);
  assert.deepEqual(state.list('attempts', (r) => r.life.state === 'ordered').map((r) => r.id), ['atlas/billing/1.1/a1']);
  assert.equal(state.get('attempts', 'nothing'), null);
  state.remove('attempts', 'atlas/billing/1.1/a1');
  assert.equal(state.list('attempts').length, 1);
  assert.throws(() => state.put('nowhere', { id: 'x' }));
  assert.throws(() => state.put('attempts', { life: {} }), 'a row without its key');
});

contract('an append table numbers rows from 1, in order, and amends one by its seq', IMPLEMENTATIONS, (open) => {
  const state = open(':memory:');
  assert.equal(state.append('requests', { at: 1, verb: 'pause' }), 1);
  assert.equal(state.append('requests', { at: 2, verb: 'retry' }), 2);
  assert.deepEqual(state.since('requests', 1).map((r) => [r.seq, r.verb]), [[2, 'retry']]);
  state.amend('requests', 1, { at: 1, verb: 'pause', life: { state: 'applied', at: 3, result: 'paused' } });
  assert.equal(state.list('requests')[0].life.state, 'applied');
  assert.throws(() => state.put('requests', { id: 'x' }), 'an append table takes no put');
  assert.equal(state.prune('requests', 2), 1);
  assert.deepEqual(state.list('requests').map((r) => r.seq), [2]);
  assert.equal(state.append('requests', { at: 4, verb: 'hold' }), 3, 'a seq is never reused');
});

contract('a transaction that throws leaves nothing behind', IMPLEMENTATIONS, (open) => {
  const state = open(':memory:');
  state.put('machines', { name: 'alpha', lastSyncAt: 1 });
  assert.throws(() => state.transaction(() => {
    state.put('machines', { name: 'alpha', lastSyncAt: 2 });
    state.append('inbox', { machine: 'alpha', at: 2, line: '{}' });
    throw new Error('crash');
  }), /crash/);
  assert.equal(state.get('machines', 'alpha').lastSyncAt, 1);
  assert.deepEqual(state.list('inbox'), []);
  assert.equal(state.transaction(() => 7), 7);
});

contract('a state reopened on its file holds what was written', IMPLEMENTATIONS, (open) => {
  const path = fresh();
  const first = open(path);
  first.put('meta', { name: 'startedAt', value: 9 });
  first.append('events', { at: 9, item: 'atlas/billing/2.2', state: 'ready', cause: null });
  first.close();
  const again = open(path);
  assert.equal(again.get('meta', 'startedAt').value, 9);
  assert.equal(again.list('events').length, 1);
  assert.throws(() => first.get('meta', 'startedAt'), 'a closed state is not read');
  again.close();
});
