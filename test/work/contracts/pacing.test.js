// Pacing and totals (part C, core/usage.js) as placement (part B) and the status read them.
import assert from 'node:assert/strict';
import { contract, deepFreeze } from './harness.js';
import { fakePace, fakeTotals } from '../fakes/cores.js';

const IMPLEMENTATIONS = [
  ['fake', () => ({ pace: fakePace, totals: fakeTotals })],
  ['real', async () => {
    const usage = await import('../../../src/work/core/usage.js');
    return { pace: usage.pace, totals: usage.totals };
  }],
];
const NOW = Date.UTC(2026, 0, 7, 12);
const ACCOUNT = { label: 'main', kind: 'subscription', monthlyCapUsd: null };
const sample = (more) => ({ attempt: 'atlas/billing/2.2/a1', account: 'main', at: NOW - 60_000, tokens: null, costUsd: null, window: null, limit: null, ...more });
const paced = (pace, samples) => pace(deepFreeze({ samples, account: ACCOUNT, now: NOW }));

contract('the pace follows the reported window: free, half from 80, none from 90', IMPLEMENTATIONS, ({ pace }) => {
  const at = (percent) => paced(pace, [sample({ window: { name: 'week', percent, resetAt: NOW + 86_400_000 } })]);
  assert.equal(at(50).kind, 'free');
  assert.equal(at(85).kind, 'half');
  const none = at(91);
  assert.equal(none.kind, 'none');
  assert.equal(none.resetAt, NOW + 86_400_000);
});

contract('a limit pauses until its reset, and not after', IMPLEMENTATIONS, ({ pace }) => {
  assert.deepEqual(paced(pace, [sample({ limit: { resetAt: NOW + 3_600_000 } })]), { kind: 'paused', resetAt: NOW + 3_600_000 });
  assert.notEqual(paced(pace, [sample({ limit: { resetAt: NOW - 1 } })]).kind, 'paused');
});

contract('without usage fields the pace says unread', IMPLEMENTATIONS, ({ pace }) => {
  assert.equal(paced(pace, [sample({})]).kind, 'unread');
});

contract('the day of an account is the sum of its attempts', IMPLEMENTATIONS, ({ totals }) => {
  const samples = deepFreeze([1, 2, 3].map((costUsd, n) => ({ ...sample({ attempt: `atlas/billing/2.${n + 1}/a1`, costUsd }), machine: 'alpha' })));
  const [main] = totals(samples, NOW);
  assert.deepEqual([main.account, main.machine, main.day], ['main', 'alpha', 6]);
});
