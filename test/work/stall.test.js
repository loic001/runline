import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stallOf } from '../../src/work/core/stall.js';

const item = (task, wait = null) => ({ id: `atlas/billing/${task}`, task, wait });
const queue = (items, persons = [], refused = []) => ({ project: 'atlas', items, persons, refused, warned: [] });

test('a project with an active item, or with no open task, is not stalled', () => {
  assert.equal(stallOf({ queue: queue([item('1.1')]), active: ['atlas/billing/1.1'], items: {}, paused: null }), null);
  assert.equal(stallOf({ queue: queue([]), active: [], items: {}, paused: null }), null);
});

test('nothing active with open tasks is a stall, and it says why by kind of wait', () => {
  const stall = stallOf({
    queue: queue([item('1.1'), item('1.2', { kind: 'order', after: 'atlas/billing/1.1' }), item('2.1')],
      [{ change: 'billing', task: '3.1', title: 'Look', reason: 'names maya' }], [{ change: 'search', reason: 'its work file is refused' }]),
    active: [],
    items: { 'atlas/billing/1.1': { state: 'stopped', cause: '5 failures' }, 'atlas/billing/2.1': { state: 'ready', cause: 'slots' } },
    paused: 'loic',
  });
  assert.deepEqual(stall, { open: 4, why: ['the project is paused by loic', '1 stopped', '1 waiting: order', '1 ready, not started: slots', '1 for a person', 'search refused: its work file is refused'] });
});

test('only tasks for a person left is a stall too: the person is the one to tell', () => {
  assert.deepEqual(stallOf({ queue: queue([], [{ change: 'billing', task: '3.1', title: 'Look', reason: 'names maya' }]), active: [], items: {}, paused: null }),
    { open: 1, why: ['1 for a person'] });
});
