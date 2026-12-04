// Placement (part B, core/placement.js place): ready runs to machines, stops for lost machines.
// Applying what it decides, then deciding again, starts and stops nothing more.
import assert from 'node:assert/strict';
import { contract, deepFreeze } from './harness.js';
import { fakePlace } from '../fakes/cores.js';
import { ORDERS } from '../fakes/messages.js';
import { LEASE_MS } from '../../../src/work/core/types.js';

const IMPLEMENTATIONS = [
  ['fake', () => fakePlace],
  ['real', async () => (await import('../../../src/work/core/placement.js')).place],
];

const NOW = 10_000_000;
const METRICS = { cores: 32, load: [2, 2, 2], ram: { total: 64e9, available: 60e9, pressure: 'normal' }, disk: { total: 1e12, available: 8e11 } };
/** A machine of the view; `pace`: the pace of its account of the default runner, held when it has slots. */
const machine = (name, slots, { pace = { kind: 'free' }, ...more } = {}) => ({
  row: { name, lastSyncAt: NOW - 5_000, metrics: METRICS, accountsSeen: { claude: 'main' }, away: null, drained: null, measured: { loadPerAttempt: 1.8, memoryPerAttempt: 1e9 } },
  slots, limits: null, paces: slots ? { claude: pace } : {}, ...more,
});
const run = (task) => ({ spec: { ...ORDERS.run[0], id: `atlas/billing/${task}/a1`, task, branch: `run/billing/${task}/a1`, folders: [] }, folders: [] });
const VIEW = deepFreeze({
  now: NOW, startedAt: NOW - 3_600_000, coordinator: 'alpha',
  machines: [machine('alpha', 2), machine('beta', 1), machine('viewer', 0)],
  live: [],
  runs: ['1.1', '1.2', '1.3', '1.4'].map(run),
});
const applied = (view, decisions) => {
  const starts = decisions.filter((d) => d.kind === 'start');
  const stopped = new Set(decisions.filter((d) => d.kind === 'stop').map((d) => d.attempt));
  const live = [...view.live.filter((a) => !stopped.has(a.id)), ...starts.map((d) => ({ id: d.spec.id, item: d.spec.id.replace(/\/a\d+$/, ''), machine: d.machine, life: { state: 'ordered' } }))];
  const placed = new Set(starts.map((d) => d.spec.id));
  return { ...view, live, runs: view.runs.filter((r) => !placed.has(r.spec.id)) };
};

contract('no machine takes more than its free slots, one without slots takes nothing, no run starts twice', IMPLEMENTATIONS, (place) => {
  const starts = place(VIEW).filter((d) => d.kind === 'start');
  assert.equal(starts.length, 3);
  const on = (name) => starts.filter((d) => d.machine === name).length;
  assert.deepEqual([on('alpha'), on('beta'), on('viewer')], [2, 1, 0]);
  assert.equal(new Set(starts.map((d) => d.spec.id)).size, starts.length);
});

contract('deciding again on what the decisions made starts nothing more', IMPLEMENTATIONS, (place) => {
  const after = applied(VIEW, place(VIEW));
  assert.deepEqual(place(deepFreeze(after)).filter((d) => d.kind === 'start'), []);
});

contract('a machine silent past its lease loses its attempts; a paused account takes nothing', IMPLEMENTATIONS, (place) => {
  const view = deepFreeze({
    ...VIEW,
    machines: [machine('alpha', 2, { pace: { kind: 'paused', resetAt: NOW + 60_000 } }), { ...machine('beta', 4), row: { ...machine('beta', 4).row, lastSyncAt: NOW - LEASE_MS - 1 } }],
    live: [{ id: 'atlas/search/1.1/a1', item: 'atlas/search/1.1', machine: 'beta', life: { state: 'running', startedAt: 1, head: null } }],
  });
  const decisions = place(view);
  assert.deepEqual(decisions.filter((d) => d.kind === 'stop').map((d) => [d.attempt, d.why]), [['atlas/search/1.1/a1', 'lost']]);
  assert.deepEqual(decisions.filter((d) => d.kind === 'start'), []);
});
