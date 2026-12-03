// One report and one set of orders, valid, as the contracts and the builders' tests use them.

const SHA = (c) => c.repeat(40);

export const REPORT = {
  v: 1, kind: 'report', machine: 'beta', sentAt: 1_000,
  metrics: { cores: 4, load: [1, 1, 1] },
  away: null,
  attempts: [
    { id: 'atlas/billing/2.2/a1', state: 'running', startedAt: 900, head: SHA('a') },
    { id: 'atlas/billing/2.1/a2', state: 'done', endedAt: 950, head: SHA('b') },
    { id: 'atlas/search/1.1/a1', state: 'failed', endedAt: 960, reason: { kind: 'not-ticked' } },
    { id: 'atlas/search/1.2/a3', state: 'reviewed', endedAt: 970, findings: ['the tick is missing'] },
    { id: 'atlas/search/1.3/a1', state: 'requeued', endedAt: 980, why: 'usage' },
  ],
  usage: [{ attempt: 'atlas/billing/2.2/a1', account: 'main', at: 990, tokens: null, costUsd: 0.4, window: { name: 'week', percent: 41, resetAt: 5_000 }, limit: null }],
  logs: [{ attempt: 'atlas/billing/2.2/a1', offset: 0, text: 'started\n' }],
};

export const ORDERS = {
  v: 1, kind: 'orders', machine: 'beta', at: 1_001,
  run: [{
    id: 'atlas/billing/2.2/a1', kind: 'work', project: 'atlas', repo: 'git@git.example:atlas.git', change: 'billing', task: '2.2', title: 'Fill the table',
    branch: 'run/billing/2.2/a1', from: SHA('c'), folders: ['packages/db'], numbers: [{ resource: 'migrations', number: 15, name: '0015_*.sql' }],
    rules: 'Never deploy.', tests: { full: 'npm test', folders: { 'packages/db': 'npm test -w db' } }, command: null, timeLimitMs: 7_200_000,
    removeEnv: ['PAYMENT_*'], mergeEnv: [], blockHosts: ['api.payments.example'], protect: ['.runline/'], account: 'main',
  }],
  stop: [{ attempt: 'atlas/search/1.4/a1', why: 'lost' }],
  ack: { attempts: ['atlas/billing/2.1/a2'], usage: 990, logs: [{ attempt: 'atlas/billing/2.2/a1', upTo: 8 }] },
  drain: null,
};
