// A fleet at work, as the rows statusOf reads (shared by the status test and the page's work adapter test).
import { SHA, roomy } from './fleet.js';

export const T = Date.UTC(2026, 11, 3, 10);
export const C1 = SHA('c');
export const C2 = SHA('d');
const stage = (name, extra = {}) => ({ name, from: 'merges', deploy: { kind: 'command', command: 'sh deploy.sh' }, check: 'sh check.sh', soakMs: 0, approve: [], rollback: null, ...extra });
const item = (task, wait = null) => ({ id: `atlas/billing/${task}`, project: 'atlas', change: 'billing', task, group: task[0], title: `Task ${task}`, folders: ['db'], numbered: [], rank: 0, wait });

/** A fleet at work: alpha runs one item, beta is drained, laptop is shown only; one merge is live in development and waits for maya in production. */
export const rowsAt = (T) => ({
  now: T,
  coordinator: { machine: 'alpha', pid: 4242, startedAt: T - 3_600_000 },
  fleet: {
    accounts: { main: { kind: 'subscription', monthlyCap: null } },
    machines: [
      { name: 'alpha', accounts: ['main'], slots: 2, work: true, limits: null },
      { name: 'beta', accounts: ['main'], slots: 2, work: true, limits: null },
      { name: 'laptop', accounts: [], slots: 0, work: false, limits: null },
    ],
  },
  machines: [
    { name: 'alpha', lastSyncAt: T - 5_000, metrics: roomy, accountsSeen: { claude: 'main' }, away: null, drained: null, measured: { loadPerAttempt: 1.8, memoryPerAttempt: 1e9 } },
    { name: 'beta', lastSyncAt: T - 4 * 60_000, metrics: roomy, accountsSeen: { claude: 'main' }, away: 'on battery', drained: { by: 'maya', why: 'its disk is full', at: T - 60_000 }, measured: { loadPerAttempt: 1.8, memoryPerAttempt: 1e9 } },
  ],
  attempts: [
    { id: 'atlas/billing/1.1/a2', item: 'atlas/billing/1.1', n: 2, kind: 'work', machine: 'alpha', branch: 'run/billing/1.1/a2', from: C1, orderedAt: T - 60_000, life: { state: 'running', startedAt: T - 55_000, head: null }, pushed: null, spec: null },
    { id: 'atlas/billing/1.1/a1', item: 'atlas/billing/1.1', n: 1, kind: 'work', machine: 'beta', branch: 'run/billing/1.1/a1', from: C1, orderedAt: T - 900_000, life: { state: 'failed', endedAt: T - 600_000, reason: { kind: 'tests-red', output: 'suite of db: RED is refused', command: 'sh test.sh db' }, head: C1, evidence: [{ command: 'sh test.sh db', code: 1, ms: 4_000, head: C1, tree: null, tail: 'suite of db: RED is refused' }] }, pushed: C1, spec: null },
  ],
  projects: [{
    project: 'atlas',
    stages: [stage('development'), stage('production', { from: 'development', approve: ['maya'] })],
    queue: {
      project: 'atlas',
      items: [item('1.1'), item('1.2', { kind: 'order', after: 'atlas/billing/1.1' })],
      persons: [{ change: 'billing', task: '3.1', title: 'Choose the bank', reason: 'heading says (a person)' }],
      refused: [{ change: 'search', reason: 'group 2 has no owner' }],
      warned: [{ change: 'docs', reason: 'group 4 has no owner in owners.docs: the change runs as one line' }],
    },
  }],
  stalled: [{ project: 'atlas', since: T - 3_600_000, why: ['1 waiting: order', '1 for a person'] }],
  items: {
    'atlas/billing/1.1': { state: 'running', cause: 'work', machine: 'alpha', attempt: 'atlas/billing/1.1/a2' },
    'atlas/billing/1.2': { state: 'waiting', cause: 'order', machine: null, attempt: null },
  },
  merges: [{ project: 'atlas', item: 'atlas/billing/0.9', attempt: 'atlas/billing/0.9/a1', life: { state: 'merged', at: T - 1_200_000, commit: C2, evidence: [{ command: 'sh test.sh db', code: 0, ms: 41_000, head: C1, tree: C1, tail: 'suite of db: ok' }, { command: 'sh test.sh', code: 0, ms: 192_000, head: C2, tree: C2, tail: 'suite: ok' }] } }],
  stageRuns: [
    { id: 'atlas/development/1', project: 'atlas', stage: 'development', commit: C2, seq: 1, life: { state: 'passed', at: T - 1_000_000 } },
    { id: 'atlas/production/1', project: 'atlas', stage: 'production', commit: C2, seq: 1, life: { state: 'awaiting-approval' } },
  ],
  usage: [{ attempt: 'atlas/billing/1.1/a2', account: 'main', machine: 'alpha', at: T - 10_000, tokens: null, costUsd: 1.5, window: { name: 'week', percent: 85, resetAt: T + 86_400_000 }, limit: null }],
});

export const ROWS = rowsAt(T);
