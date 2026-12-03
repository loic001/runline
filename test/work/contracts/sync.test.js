// Sync (part B, src/work/sync.js handleSync): a report in, orders out, the machine named by its
// key. Users: the machine agent (part B) through a Transport; the coordinator's loop reads the inbox.
import assert from 'node:assert/strict';
import { contract } from './harness.js';
import { ORDERS, REPORT } from '../fakes/messages.js';
import { encode, parseOrders } from '../../../src/work/core/protocol.js';
import { fakeHandleSync } from '../fakes/cores.js';
import { openFakeState } from '../fakes/state.js';
import { fakeTransport } from '../fakes/ssh.js';

const IMPLEMENTATIONS = [
  ['fake', () => fakeHandleSync],
  ['real', async () => (await import('../../../src/work/sync.js')).handleSync],
];

contract('a report is kept for the loop and answered with orders for that machine', IMPLEMENTATIONS, async (handleSync) => {
  const state = openFakeState();
  const ssh = fakeTransport('beta', (machine, line) => handleSync(state, machine, line, 2_000));
  const answer = parseOrders(await ssh.exchange(encode(REPORT)), 'beta');
  assert.equal(answer.ok, true, answer.why);
  assert.deepEqual(answer.orders.run, []);
  assert.deepEqual(state.list('inbox').map((r) => r.machine), ['beta']);
});

contract('the orders the coordinator wrote are given as they are, twice the same', IMPLEMENTATIONS, async (handleSync) => {
  const state = openFakeState();
  state.put('orders', { machine: 'beta', line: encode(ORDERS) });
  const first = handleSync(state, 'beta', encode(REPORT), 2_000);
  const second = handleSync(state, 'beta', encode(REPORT), 2_000);
  assert.equal(first, second);
  assert.deepEqual(parseOrders(first, 'beta').orders.run.map((s) => s.id), ['atlas/billing/2.2/a1']);
});

contract('a line for another machine, or of another version, is refused and nothing is kept', IMPLEMENTATIONS, async (handleSync) => {
  const state = openFakeState();
  for (const line of [encode({ ...REPORT, machine: 'alpha' }), encode({ ...REPORT, v: 9 }), 'reboot']) {
    assert.equal(JSON.parse(handleSync(state, 'beta', line, 2_000)).kind, 'refused');
  }
  assert.deepEqual(state.list('inbox'), []);
});
