// What an attempt is told and what follows it (part C, src/work/core/attempts.js). Pure.
import test from 'node:test';
import assert from 'node:assert/strict';
import { attemptEnv, instructions, isTicked, protectedFiles, specOf, verdict } from '../../src/work/core/attempts.js';
import { readWork } from '../../src/work/core/work-file.js';
import { parseOrders, encode } from '../../src/work/core/protocol.js';
import { ORDERS } from './fakes/messages.js';
import { deepFreeze, SHA } from './contracts/harness.js';

const SPEC = deepFreeze({ ...ORDERS.run[0], base: null, findings: [] });
const head = (text) => Object.fromEntries(text.split('\n\n')[0].split('\n').map((line) => line.split(/: (.*)/s).slice(0, 2)));

test('the instructions begin with the lines a scripted agent reads, then a blank line', () => {
  const text = instructions(SPEC);
  assert.deepEqual(head(text), {
    project: 'atlas', change: 'billing', task: '2.2', kind: 'work',
    folders: 'packages/db', numbers: 'migrations 0015 (0015_*.sql)',
  });
});

test('the instructions name the task, what done means, the owned tests and the rules word for word', () => {
  const text = instructions({ ...SPEC, rules: 'Never deploy.\nNever touch billing keys.\n' });
  assert.match(text, /2\.2 Fill the table/);
  assert.match(text, /openspec\/changes\/billing\/tasks\.md/);
  assert.match(text, /- \[x\] 2\.2/);
  assert.match(text, /npm test -w db/);
  assert.match(text, /Never deploy\.\nNever touch billing keys\.\n/);
});

test('a task that owns no folder and holds no number says so in its head lines', () => {
  const got = head(instructions({ ...SPEC, folders: [], numbers: [], tests: { full: 'npm test', folders: {} } }));
  assert.equal(got.folders, '');
  assert.equal(got.numbers, '');
  assert.match(instructions({ ...SPEC, folders: [], numbers: [], tests: { full: 'npm test', folders: {} } }), /`npm test`/);
});

test('a fix is told the findings of the review, a review is told to change nothing and how to answer', () => {
  const fix = instructions({ ...SPEC, kind: 'fix', branch: 'run/billing/2.2/a3', findings: ['the table has no index', 'the tick is missing'] });
  assert.equal(head(fix).kind, 'fix');
  assert.match(fix, /- the table has no index\n- the tick is missing/);
  const review = instructions({ ...SPEC, kind: 'review', branch: null, base: SHA('d') });
  assert.equal(head(review).kind, 'review');
  assert.match(review, new RegExp(`git diff ${SHA('d')} HEAD`));
  assert.match(review, /finding: /);
  assert.match(review, /review: clean/);
});

test('the environment loses every removed name, keeps the rest and names the attempt', () => {
  const env = deepFreeze({ PATH: '/bin', PAYMENT_SECRET_KEY: 'x', PAYMENT_ID: 'y', CLOUD_TOKEN: 'z', CLOUD_TOKENS: 'kept', KEPT: 'k' });
  const got = attemptEnv(env, ['PAYMENT_*', 'CLOUD_TOKEN'], 'atlas/billing/2.2/a1');
  assert.deepEqual(got, { PATH: '/bin', CLOUD_TOKENS: 'kept', KEPT: 'k', RUNLINE_ATTEMPT: 'atlas/billing/2.2/a1' });
});

test('a RUNLINE_ATTEMPT of the machine is replaced by the attempt', () => {
  assert.equal(attemptEnv({ RUNLINE_ATTEMPT: 'other' }, [], 'atlas/billing/2.2/a1').RUNLINE_ATTEMPT, 'atlas/billing/2.2/a1');
});

const WORK = readWork([
  'version: 1', 'project: atlas', 'integration: integ/main', 'run: [billing]',
  'tests:', '  full: npm test', '  folders:', '    packages/db: npm test -w db',
  'agents:', '  timeLimit: 30m', '  attempts: 3',
  'guard:', '  removeEnv: [PAYMENT_*]', '  blockHosts: [api.payments.example]', '  protect: [.runline/, openspec/config.yaml]',
].join('\n') + '\n').work;
const PROJECT = deepFreeze({ folder: '/srv/atlas', remote: 'git@git.example:atlas.git', integrationHead: SHA('c'), work: WORK, problems: [], tasks: {}, numberedFiles: {}, rules: 'Never deploy.' });
const ITEM = deepFreeze({ id: 'atlas/billing/2.2', project: 'atlas', change: 'billing', task: '2.2', group: '2', title: 'Fill the table', folders: ['packages/db'], numbered: ['migrations'], rank: 0, wait: null });
const NUMBERS = deepFreeze([{ resource: 'migrations', number: 15, name: '0015_*.sql' }]);

test('the spec of a first work attempt starts at the integration head and carries the project rules', () => {
  const spec = specOf(deepFreeze({ item: ITEM, run: { run: 'work', n: 1, from: null }, project: PROJECT, numbers: NUMBERS, account: 'main' }));
  assert.deepEqual(spec, {
    id: 'atlas/billing/2.2/a1', kind: 'work', project: 'atlas', repo: 'git@git.example:atlas.git', change: 'billing', task: '2.2', title: 'Fill the table',
    branch: 'run/billing/2.2/a1', from: SHA('c'), folders: ['packages/db'], numbers: NUMBERS,
    rules: 'Never deploy.', tests: { full: 'npm test', folders: { 'packages/db': 'npm test -w db' } }, command: null, timeLimitMs: 1_800_000,
    removeEnv: ['PAYMENT_*'], blockHosts: ['api.payments.example'], protect: ['.runline/', 'openspec/config.yaml'], account: 'main',
    base: null, findings: [],
  });
  const wire = parseOrders(encode({ ...ORDERS, run: [spec] }), 'beta');
  assert.equal(wire.ok, true, wire.why);
  assert.deepEqual(wire.orders.run[0], spec);
});

test('a review has no branch and reads the head it was given; a fix carries its findings', () => {
  const review = specOf({ item: ITEM, run: { run: 'review', n: 2, from: SHA('a'), base: SHA('c') }, project: PROJECT, numbers: NUMBERS, account: 'main' });
  assert.deepEqual([review.id, review.branch, review.from, review.base], ['atlas/billing/2.2/a2', null, SHA('a'), SHA('c')]);
  const fix = specOf({ item: ITEM, run: { run: 'fix', n: 3, from: SHA('a'), base: SHA('c'), findings: ['no index'] }, project: PROJECT, numbers: NUMBERS, account: 'main' });
  assert.deepEqual([fix.branch, fix.from, fix.findings], ['run/billing/2.2/a3', SHA('a'), ['no index']]);
});

test('a project command is carried as written', () => {
  const work = { ...WORK, agents: { ...WORK.agents, command: 'node scripts/agent.mjs {file}' } };
  const spec = specOf({ item: ITEM, run: { run: 'work', n: 1, from: null }, project: { ...PROJECT, work }, numbers: [], account: null });
  assert.equal(spec.command, 'node scripts/agent.mjs {file}');
});

const PROVED = deepFreeze({ timedOut: false, exitCode: 0, newCommit: true, ticked: true, testsRan: true, testsGreen: true, testsOutput: '', checksGreen: true, checksOutput: '', head: SHA('e'), pushed: true });
const failedFor = (facts) => {
  const got = verdict({ ...PROVED, ...facts });
  return got.state === 'failed' ? got.reason : got;
};

test('done only with a commit, the tick, tests run and green, checks green and the branch pushed', () => {
  assert.deepEqual(verdict(PROVED), { state: 'done', head: SHA('e') });
  assert.deepEqual(failedFor({ timedOut: true, exitCode: null }), { kind: 'time-limit' });
  assert.deepEqual(failedFor({ exitCode: 2 }), { kind: 'exit', code: 2 });
  assert.deepEqual(failedFor({ newCommit: false, ticked: false }), { kind: 'no-commit' });
  assert.deepEqual(failedFor({ ticked: false }), { kind: 'not-ticked' });
  assert.deepEqual(failedFor({ testsRan: false, testsGreen: false }), { kind: 'tests-not-run' });
  assert.deepEqual(failedFor({ testsGreen: false, testsOutput: '1 failing' }), { kind: 'tests-red', output: '1 failing' });
  assert.deepEqual(failedFor({ checksGreen: false, checksOutput: '.runline/x changed' }), { kind: 'checks-red', output: '.runline/x changed' });
  assert.equal(failedFor({ pushed: false }).kind, 'checks-red');
});

test('the first broken proof is the reason: a timed-out agent with no commit failed on its time', () => {
  assert.deepEqual(failedFor({ timedOut: true, exitCode: null, newCommit: false, ticked: false, testsRan: false }), { kind: 'time-limit' });
  assert.deepEqual(failedFor({ ticked: false, testsGreen: false }), { kind: 'not-ticked' });
});

test('the tick of 2.2 is its own line, not the tick of 2.20 nor an open 2.2', () => {
  assert.equal(isTicked('- [x] 2.20 Other\n- [ ] 2.2 Fill the table\n', '2.2'), false);
  assert.equal(isTicked('- [ ] 2.20 Other\n  - [x] 2.2 Fill the table\n', '2.2'), true);
});

test('protect covers a folder, a file and its folder, and a glob', () => {
  const files = ['.runline/work.yaml', 'openspec/config.yaml', 'db/0015_a.sql', 'db/x/0016_b.sql', 'src/a.js'];
  assert.deepEqual(protectedFiles(files, ['.runline/', 'openspec/config.yaml', 'db/*.sql']), ['.runline/work.yaml', 'openspec/config.yaml', 'db/0015_a.sql']);
  assert.deepEqual(protectedFiles(files, ['db/**']), ['db/0015_a.sql', 'db/x/0016_b.sql']);
});
