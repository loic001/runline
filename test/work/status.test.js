// status.json (task 6.1): what the page reads of the work. The value is pure (core/status.js),
// written by the coordinator every 15 s by rename, and every field is the one docs/contract.md
// names, no more and no fewer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { STATUS_SCHEMA, statusOf } from '../../src/work/core/status.js';
import { LEASE_MS, STATUS_EVERY_MS } from '../../src/work/core/types.js';
import { STATUS_FILE, statusWriter } from '../../src/work/coordinator.js';
import { fleetOf, roomy, SHA } from './fleet.js';
import { world } from './e2e/world.js';

const T = Date.UTC(2026, 11, 3, 10);
const C1 = SHA('c');
const C2 = SHA('d');
const stage = (name, extra = {}) => ({ name, from: 'merges', deploy: { kind: 'command', command: 'sh deploy.sh' }, check: 'sh check.sh', soakMs: 0, approve: [], rollback: null, ...extra });
const item = (task, wait = null) => ({ id: `atlas/billing/${task}`, project: 'atlas', change: 'billing', task, group: task[0], title: `Task ${task}`, folders: ['db'], numbered: [], rank: 0, wait });

/** A fleet at work: alpha runs one item, beta is drained, laptop is shown only; one merge is live in development and waits for maya in production. */
export const ROWS = {
  now: T,
  coordinator: { machine: 'alpha', pid: 4242, startedAt: T - 3_600_000 },
  fleet: {
    accounts: { main: { kind: 'subscription', monthlyCap: null } },
    machines: [
      { name: 'alpha', account: 'main', slots: 2, work: true, limits: null },
      { name: 'beta', account: 'main', slots: 2, work: true, limits: null },
      { name: 'laptop', account: null, slots: 0, work: false, limits: null },
    ],
  },
  machines: [
    { name: 'alpha', lastSyncAt: T - 5_000, metrics: roomy, accountSeen: 'main', away: null, drained: null, measured: { loadPerAttempt: 1.8, memoryPerAttempt: 1e9 } },
    { name: 'beta', lastSyncAt: T - 4 * 60_000, metrics: roomy, accountSeen: 'main', away: 'on battery', drained: { by: 'maya', why: 'its disk is full', at: T - 60_000 }, measured: { loadPerAttempt: 1.8, memoryPerAttempt: 1e9 } },
  ],
  attempts: [
    { id: 'atlas/billing/1.1/a2', item: 'atlas/billing/1.1', n: 2, kind: 'work', machine: 'alpha', branch: 'run/billing/1.1/a2', from: C1, orderedAt: T - 60_000, life: { state: 'running', startedAt: T - 55_000, head: null }, pushed: null, spec: null },
    { id: 'atlas/billing/1.1/a1', item: 'atlas/billing/1.1', n: 1, kind: 'work', machine: 'beta', branch: 'run/billing/1.1/a1', from: C1, orderedAt: T - 900_000, life: { state: 'failed', endedAt: T - 600_000, reason: { kind: 'not-ticked' } }, pushed: null, spec: null },
  ],
  projects: [{
    project: 'atlas',
    stages: [stage('development'), stage('production', { from: 'development', approve: ['maya'] })],
    queue: {
      project: 'atlas',
      items: [item('1.1'), item('1.2', { kind: 'order', after: 'atlas/billing/1.1' })],
      persons: [{ change: 'billing', task: '3.1', title: 'Choose the bank', reason: 'heading says (a person)' }],
      refused: [{ change: 'search', reason: 'group 2 has no owner' }],
    },
  }],
  items: {
    'atlas/billing/1.1': { state: 'running', cause: 'work', machine: 'alpha', attempt: 'atlas/billing/1.1/a2' },
    'atlas/billing/1.2': { state: 'waiting', cause: 'order', machine: null, attempt: null },
  },
  merges: [{ project: 'atlas', item: 'atlas/billing/0.9', attempt: 'atlas/billing/0.9/a1', life: { state: 'merged', at: T - 1_200_000, commit: C2 } }],
  stageRuns: [
    { id: 'atlas/development/1', project: 'atlas', stage: 'development', commit: C2, seq: 1, life: { state: 'passed', at: T - 1_000_000 } },
    { id: 'atlas/production/1', project: 'atlas', stage: 'production', commit: C2, seq: 1, life: { state: 'awaiting-approval' } },
  ],
  usage: [{ attempt: 'atlas/billing/1.1/a2', account: 'main', machine: 'alpha', at: T - 10_000, tokens: null, costUsd: 1.5, window: { name: 'week', percent: 85, resetAt: T + 86_400_000 }, limit: null }],
};

test('the status names each machine with its slots, items, leases and pace, each item with its state, machine and attempt, and where each merge is live', () => {
  const status = statusOf(ROWS);
  assert.equal(status.schema, STATUS_SCHEMA);
  assert.deepEqual([status.kind, status.at, status.coordinator], ['work-status', T, ROWS.coordinator]);
  const [alpha, beta, laptop] = status.machines;
  assert.deepEqual(alpha, {
    name: 'alpha', account: 'main', slots: 2, running: 1, free: 0, answering: true, lastSyncAt: T - 5_000, away: null, drained: null,
    pace: { kind: 'half', percent: 85, window: 'week' },
    items: ['atlas/billing/1.1'],
    leases: [{ attempt: 'atlas/billing/1.1/a2', item: 'atlas/billing/1.1', expiresAt: T - 5_000 + LEASE_MS }],
  }, 'the pace halves its two slots, and its one attempt takes the one left');
  assert.deepEqual([beta.answering, beta.free, beta.away, beta.drained], [false, 0, 'on battery', { by: 'maya', why: 'its disk is full' }]);
  assert.deepEqual([laptop.slots, laptop.answering, laptop.lastSyncAt, laptop.leases], [0, false, null, []]);
  assert.deepEqual(status.items, [
    { id: 'atlas/billing/1.1', project: 'atlas', change: 'billing', task: '1.1', title: 'Task 1.1', state: 'running', cause: 'work', wait: null, machine: 'alpha', attempt: 'atlas/billing/1.1/a2', failures: 1 },
    { id: 'atlas/billing/1.2', project: 'atlas', change: 'billing', task: '1.2', title: 'Task 1.2', state: 'waiting', cause: 'order', wait: { kind: 'order', after: 'atlas/billing/1.1' }, machine: null, attempt: null, failures: 0 },
  ]);
  assert.deepEqual(status.persons, [{ project: 'atlas', change: 'billing', task: '3.1', title: 'Choose the bank', reason: 'heading says (a person)' }]);
  assert.deepEqual(status.refused, [{ project: 'atlas', change: 'search', reason: 'group 2 has no owner' }]);
  assert.deepEqual(status.merged, [{ item: 'atlas/billing/0.9', project: 'atlas', commit: C2, at: T - 1_200_000, live: 'development' }]);
  assert.deepEqual(status.stages, [
    { project: 'atlas', stage: 'development', state: 'open', live: C2, awaiting: null },
    { project: 'atlas', stage: 'production', state: 'busy', live: null, awaiting: C2 },
  ]);
  assert.deepEqual(status.usage, [{ account: 'main', kind: 'subscription', day: 1.5, week: 1.5, month: 1.5, unit: 'usd', pace: { kind: 'half', percent: 85, window: 'week' } }]);
});

/** The key paths of a value: arrays as `[]`; null and the tagged unions `pace` and `wait` are leaves. */
function paths(value, at = '') {
  if (Array.isArray(value)) return value.flatMap((one) => paths(one, `${at}[]`));
  if (value === null || typeof value !== 'object' || /\.(pace|wait)$/.test(at)) return [at];
  return Object.entries(value).flatMap(([key, one]) => paths(one, at ? `${at}.${key}` : key));
}

test('every field of status.json is the one docs/contract.md names, and every field it names is written', () => {
  const doc = readFileSync(join(import.meta.dirname, '../../docs/contract.md'), 'utf8');
  const section = doc.split(/^## /m).find((part) => part.startsWith('status.json'));
  assert.ok(section, 'docs/contract.md has a section "status.json"');
  const named = new Set([...section.matchAll(/^\| `([^`]+)` \|/gm)].map(([, path]) => path));
  const written = new Set(paths(statusOf(ROWS)));
  assert.deepEqual([...written].filter((path) => !named.has(path)).sort(), [], 'written and not in the document');
  assert.deepEqual([...named].filter((path) => !written.has(path)).sort(), [], 'in the document and never written');
  assert.match(section, new RegExp(`schema ${STATUS_SCHEMA}\\b`), 'the document names the schema version');
});

test('the coordinator writes the status at its first tick and then every 15 seconds, never between', async () => {
  const written = [];
  const fleet = fleetOf({ writeStatus: async (rows) => written.push(statusOf(rows)) });
  await fleet.round();
  for (let i = 0; i < 5; i += 1) {
    await fleet.clock.advance(5_000);
    await fleet.round();
  }
  assert.deepEqual(written.map((s) => s.at - written[0].at), [0, STATUS_EVERY_MS], 'at 0 and 15 s of six ticks 5 s apart');
  assert.deepEqual(written[1].items.map((i) => [i.id, i.state]), [['atlas/billing/1.1', 'running'], ['atlas/billing/1.2', 'waiting'], ['atlas/billing/2.1', 'waiting']]);
  assert.equal(written[1].machines.reduce((sum, m) => sum + m.running, 0), 1);
});

test('status.json is replaced whole by a rename: a reader never sees half a file, and no temporary file is left', async () => {
  const root = mkdtempSync(join(tmpdir(), 'runline-status-'));
  const write = statusWriter(root);
  await write({ ...ROWS });
  await write({ ...ROWS, now: T + STATUS_EVERY_MS });
  const got = JSON.parse(readFileSync(join(root, STATUS_FILE), 'utf8'));
  assert.deepEqual([got.schema, got.at], [STATUS_SCHEMA, T + STATUS_EVERY_MS]);
  assert.deepEqual(readdirSync(join(root, '.runline')), ['status.json']);
});

test('the real coordinator writes status.json beside its state', async (t) => {
  const w = world({ small: true });
  t.after(w.cleanup);
  await w.round();
  await w.round();
  const path = join(w.root, STATUS_FILE);
  assert.ok(existsSync(path), 'status.json is written');
  const got = JSON.parse(readFileSync(path, 'utf8'));
  assert.deepEqual([got.schema, got.coordinator.machine, got.machines.map((m) => m.name)], [STATUS_SCHEMA, 'alpha', ['alpha', 'beta']]);
  assert.ok(got.items.some((i) => i.id === 'atlas/billing/1.1'));
});
