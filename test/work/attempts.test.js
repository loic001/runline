// What an attempt is told and what follows it (part C, src/work/core/attempts.js). Pure.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PROCESS, attemptEnv, findingsOf, foundOf, instructions, isTicked, nextRun, protectedFiles, specOf, verdict } from '../../src/work/core/attempts.js';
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

test('every agent is told that runline is the process: no workflow of its own, before the rules that may ask for one', () => {
  for (const kind of ['work', 'fix', 'review']) {
    const text = instructions({ ...SPEC, kind, branch: kind === 'review' ? null : SPEC.branch, rules: 'Use the tdd skill for money code.\n' });
    assert.match(text, /Start no process of your own: no workflow or planning skill \(pstack, Superpowers or another\)/, kind);
    assert.ok(text.indexOf(PROCESS) < text.indexOf('Use the tdd skill'), `${kind}: the rules come after, and may ask for a skill`);
  }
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

test('4.3: a research task is told kind research and its document; a fix of it is told the document too', () => {
  const doc = 'openspec/changes/billing/research/2.2.md';
  const text = instructions({ ...SPEC, folders: [], numbers: [], research: doc });
  assert.equal(head(text).kind, 'research');
  assert.match(text, /openspec\/changes\/billing\/research\/2\.2\.md/);
  assert.match(text, /nothing else/);
  assert.doesNotMatch(text, /the tests pass/, 'a research attempt runs no test');
  const fix = instructions({ ...SPEC, kind: 'fix', folders: [], numbers: [], research: doc, findings: ['the totals of March are missing'] });
  assert.equal(head(fix).kind, 'fix');
  assert.match(fix, /research\/2\.2\.md/);
  assert.match(fix, /the totals of March are missing/);
  assert.equal(head(instructions({ ...SPEC, research: null })).kind, 'work', 'research null: as before');
});

test('4.3: a plan attempt is told kind plan, the change it writes and nothing else', () => {
  const text = instructions({ ...SPEC, kind: 'plan', change: 'invoices', task: '', title: 'Show the invoices of a customer', folders: [], numbers: [], branch: null });
  assert.deepEqual(head(text), { project: 'atlas', change: 'invoices', task: '', kind: 'plan', folders: '', numbers: '' });
  assert.match(text, /Show the invoices of a customer/);
  assert.match(text, /openspec\/changes\/invoices\//);
  assert.doesNotMatch(text, /tick|the tests pass/, 'a plan has no task to tick and no test to pass');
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
    rules: 'Never deploy.', tests: { full: 'npm test', folders: { 'packages/db': 'npm test -w db' } }, command: null,
    agent: { name: 'default', runner: 'claude', model: null, effort: null, argv: ['claude', '-p', '{text}', '--output-format', 'stream-json', '--verbose'] }, timeLimitMs: 1_800_000,
    removeEnv: ['PAYMENT_*'], mergeEnv: [], blockHosts: ['api.payments.example'], protect: ['.runline/', 'openspec/config.yaml'], account: 'main',
    base: null, findings: [], checks: [], research: null, found: null,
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

// ---------------------------------------------------------------- what follows an attempt (4.4, 4.5)

const ITEM_ID = 'atlas/billing/2.2';
const at = (n, kind, life, from = SHA('c')) => ({ id: `${ITEM_ID}/a${n}`, item: ITEM_ID, n, kind, machine: 'beta', branch: kind === 'review' ? null : `run/billing/2.2/a${n}`, from, orderedAt: n, life });
const done = (n, kind, head, from) => at(n, kind, { state: 'done', endedAt: n, head }, from);
const reviewed = (n, of, findings) => at(n, 'review', { state: 'reviewed', endedAt: n, findings }, of);
const failed = (n, kind, reason, from) => at(n, kind, { state: 'failed', endedAt: n, reason }, from);
const requeued = (n, kind, why, from) => at(n, kind, { state: 'requeued', endedAt: n, why }, from);
const next = (attempts, control = null, allowed = 3) => nextRun(deepFreeze({ attempts, control, allowed }));

test('a new item runs its work from the integration head', () => {
  assert.deepEqual(next([]), { kind: 'run', run: 'work', n: 1, from: null });
});

test('a done work is reviewed at its head, against the commit it started from', () => {
  assert.deepEqual(next([done(1, 'work', SHA('a'))]), { kind: 'run', run: 'review', n: 2, from: SHA('a'), base: SHA('c') });
});

test('a clean review sends the reviewed attempt to the merge', () => {
  assert.deepEqual(next([done(1, 'work', SHA('a')), reviewed(2, SHA('a'), [])]), { kind: 'merge', attempt: `${ITEM_ID}/a1` });
});

test('a finding leads to one fix from the reviewed head, then a second review', () => {
  const work = [done(1, 'work', SHA('a')), reviewed(2, SHA('a'), ['no index'])];
  assert.deepEqual(next(work), { kind: 'run', run: 'fix', n: 3, from: SHA('a'), base: SHA('c'), findings: ['no index'] });
  const fixed = [...work, done(3, 'fix', SHA('b'), SHA('a'))];
  assert.deepEqual(next(fixed), { kind: 'run', run: 'review', n: 4, from: SHA('b'), base: SHA('c') });
  assert.deepEqual(next([...fixed, reviewed(4, SHA('b'), [])]), { kind: 'merge', attempt: `${ITEM_ID}/a3` });
});

test('findings after the fix count one failure and a new work follows', () => {
  const attempts = [done(1, 'work', SHA('a')), reviewed(2, SHA('a'), ['no index']), done(3, 'fix', SHA('b'), SHA('a')), reviewed(4, SHA('b'), ['still no index'])];
  assert.deepEqual(next(attempts), { kind: 'run', run: 'work', n: 5, from: null });
  assert.deepEqual(next(attempts, null, 1), { kind: 'stopped', reason: '1 failure, the last: findings after the fix: still no index' });
});

test('an attempt still ordered or running makes the item wait', () => {
  assert.deepEqual(next([at(1, 'work', { state: 'running', startedAt: 1, head: null })]), { kind: 'wait' });
  assert.deepEqual(next([done(1, 'work', SHA('a')), at(2, 'review', { state: 'ordered' }, SHA('a'))]), { kind: 'wait' });
});

test('a failed review is run again on the same head, after counting its failure', () => {
  const attempts = [done(1, 'work', SHA('a')), failed(2, 'review', { kind: 'time-limit' }, SHA('a'))];
  assert.deepEqual(next(attempts), { kind: 'run', run: 'review', n: 3, from: SHA('a'), base: SHA('c') });
});

test('a review answers for what it read: findings is all a review can say', () => {
  assert.deepEqual(findingsOf(['thinking', 'review: clean']), []);
  assert.deepEqual(findingsOf(['Read it.\nfinding: no index on the table\n  Finding:  the tick has no work  ']), ['no index on the table', 'the tick has no work'], 'a message of several lines: what readLine gives of a result');
  assert.deepEqual(findingsOf(['looks good to me']), ['the review ended without a verdict: no "finding: " line and no "review: clean" line']);
});

test('three failures stop the item with its last reason; requeues count none', () => {
  const attempts = [
    failed(1, 'work', { kind: 'not-ticked' }), requeued(2, 'work', 'lost'), requeued(3, 'work', 'usage'),
    failed(4, 'work', { kind: 'time-limit' }), done(5, 'work', SHA('a')), reviewed(6, SHA('a'), []),
  ];
  assert.deepEqual(next(attempts.slice(0, 5)), { kind: 'run', run: 'review', n: 6, from: SHA('a'), base: SHA('c') });
  const third = [...attempts.slice(0, 5), failed(6, 'review', { kind: 'exit', code: 1 }, SHA('a'))];
  assert.deepEqual(next(third), { kind: 'stopped', reason: '3 failures, the last: the agent ended with code 1' });
});

test('a red merge counts a failure of the attempt that was merged', () => {
  const attempts = [failed(1, 'work', { kind: 'red-merge', output: 'suite red' }), reviewed(2, SHA('a'), [])];
  assert.deepEqual(next(attempts), { kind: 'run', run: 'work', n: 3, from: null });
});

test('a stopped item starts again only after a retry, which counts failures from there', () => {
  const stopped = [failed(1, 'work', { kind: 'no-commit' }), failed(2, 'work', { kind: 'no-commit' }), failed(3, 'work', { kind: 'not-ticked' })];
  assert.equal(next(stopped).kind, 'stopped');
  const retry = { item: ITEM_ID, kind: 'clear', reason: 'retry', by: 'maya', at: 9, afterAttempt: 3 };
  assert.deepEqual(next(stopped, retry), { kind: 'run', run: 'work', n: 4, from: null });
  const again = [...stopped, failed(4, 'work', { kind: 'no-commit' }), failed(5, 'work', { kind: 'no-commit' })];
  assert.equal(next(again, retry).kind, 'run');
  assert.deepEqual(next([...again, failed(6, 'work', { kind: 'tests-red', output: '' })], retry), { kind: 'stopped', reason: '3 failures, the last: the tests were red' });
});

test('a person holds or stops an item; the hold waits, the stop names who and why', () => {
  const hold = { item: ITEM_ID, kind: 'hold', reason: 'wait for the schema', by: 'sam', at: 1, afterAttempt: 0 };
  assert.deepEqual(next([], hold), { kind: 'wait' });
  assert.deepEqual(next([], { ...hold, kind: 'stop' }), { kind: 'stopped', reason: 'stopped by sam: wait for the schema' });
});

test('a lost work resumes from its last pushed commit when the coordinator kept it, and is reviewed against its first base', () => {
  const lost = { ...at(1, 'work', { state: 'requeued', endedAt: 2, why: 'lost' }), pushed: SHA('a') };
  assert.deepEqual(next([lost]), { kind: 'run', run: 'work', n: 2, from: SHA('a') });
  assert.deepEqual(next([{ ...lost, pushed: null }]), { kind: 'run', run: 'work', n: 2, from: null }, 'nothing pushed: from the integration head');
  assert.deepEqual(next([lost, done(2, 'work', SHA('b'), SHA('a'))]), { kind: 'run', run: 'review', n: 3, from: SHA('b'), base: SHA('c') });
});

test('an end that does not fit the kind of the attempt counts a failure: a work reported reviewed, a review reported done', () => {
  const reviewed = (n) => at(n, 'work', { state: 'reviewed', endedAt: n, findings: [] });
  assert.deepEqual(nextRun({ attempts: [reviewed(1)], control: null, allowed: 3 }), { kind: 'run', run: 'work', n: 2, from: null });
  const six = [1, 2, 3, 4, 5, 6].map(reviewed);
  assert.deepEqual(nextRun({ attempts: six, control: null, allowed: 3 }), { kind: 'stopped', reason: '6 failures, the last: its machine reported an end that does not fit a work attempt' });
  const done = at(1, 'work', { state: 'done', endedAt: 1, head: SHA('d') });
  const reviewDone = at(2, 'review', { state: 'done', endedAt: 2, head: SHA('d') }, SHA('d'));
  const three = [done, reviewDone, at(3, 'review', { state: 'done', endedAt: 3, head: SHA('d') }, SHA('d')), at(4, 'review', { state: 'done', endedAt: 4, head: SHA('d') }, SHA('d'))];
  assert.equal(nextRun({ attempts: three, control: null, allowed: 3 }).kind, 'stopped');
});

// ---------------------------------------------------------------- the fix loop (runline-runners 3.1, 3.2)

const fixesOf = (fixes) => (attempts) => nextRun(deepFreeze({ attempts, control: null, allowed: 3, fixes }));
const red = (n, kind, head, from) => ({ ...failed(n, kind, { kind: 'tests-red', output: 'not ok 1 - totals\n', command: 'npm test -w db' }, from), life: { state: 'failed', endedAt: n, reason: { kind: 'tests-red', output: 'not ok 1 - totals\n', command: 'npm test -w db' }, head } });
const wanting = (n, kind, reason, head, from) => at(n, kind, { state: 'failed', endedAt: n, reason, head }, from);

test('3.2: with fixes 1, today\'s sequences are unchanged: one fix after findings, and findings after it count a failure', () => {
  const one = fixesOf(1);
  const work = [done(1, 'work', SHA('a')), reviewed(2, SHA('a'), ['no index'])];
  assert.deepEqual(one(work), { kind: 'run', run: 'fix', n: 3, from: SHA('a'), base: SHA('c'), findings: ['no index'] });
  const twice = [...work, done(3, 'fix', SHA('b'), SHA('a')), reviewed(4, SHA('b'), ['still no index'])];
  assert.deepEqual(one(twice), { kind: 'run', run: 'work', n: 5, from: null });
  assert.deepEqual(nextRun(deepFreeze({ attempts: twice, control: null, allowed: 3 })), one(twice), 'fixes is 1 when not given');
});

test('3.2: red owned tests get a fix from the pushed head with the command and its output, no failure counted, as many rounds as fixes allows', () => {
  const tests = { cause: 'tests', command: 'npm test -w db', output: 'not ok 1 - totals' };
  const work = [red(1, 'work', SHA('a'))];
  assert.deepEqual(fixesOf(0)(work), { kind: 'run', run: 'work', n: 2, from: null }, 'fixes 0: a failure, and work from the integration head');
  assert.deepEqual(fixesOf(1)(work), { kind: 'run', run: 'fix', n: 2, from: SHA('a'), base: SHA('c'), found: tests });
  assert.deepEqual(fixesOf(2)(work), { kind: 'run', run: 'fix', n: 2, from: SHA('a'), base: SHA('c'), found: tests });
  const fixedRed = [...work, red(2, 'fix', SHA('b'), SHA('a'))];
  assert.deepEqual(fixesOf(1)(fixedRed), { kind: 'run', run: 'work', n: 3, from: null }, 'fixes 1: the second red counts the failure');
  assert.deepEqual(fixesOf(2)(fixedRed), { kind: 'run', run: 'fix', n: 3, from: SHA('b'), base: SHA('c'), found: tests }, 'fixes 2: the next fix starts from the first fix\'s head');
  const stopped = nextRun(deepFreeze({ attempts: [...fixedRed, red(3, 'fix', SHA('d'), SHA('b'))], control: null, allowed: 1, fixes: 2 }));
  assert.deepEqual(stopped, { kind: 'stopped', reason: '1 failure, the last: the tests were red' }, 'two rounds spent: one failure, not three');
});

test('3.2: fixes 2: red tests, then a fix reviewed with findings, get a second fix from the first fix\'s head', () => {
  const attempts = [red(1, 'work', SHA('a')), done(2, 'fix', SHA('b'), SHA('a')), reviewed(3, SHA('b'), ['the totals still round down'])];
  assert.deepEqual(fixesOf(2)(attempts), { kind: 'run', run: 'fix', n: 4, from: SHA('b'), base: SHA('c'), findings: ['the totals still round down'] });
  assert.deepEqual(fixesOf(1)(attempts), { kind: 'run', run: 'work', n: 4, from: null });
  assert.deepEqual(fixesOf(2)([...attempts, done(4, 'fix', SHA('d'), SHA('b'))]), { kind: 'run', run: 'review', n: 5, from: SHA('d'), base: SHA('c') }, 'a fix that ends done is reviewed against the base of the work');
});

test('3.2: a red named check, a conflict and a red merge are found wanting too; other failures and a failure with no head are not', () => {
  const check = wanting(1, 'work', { kind: 'named-check-red', name: 'e2e', command: 'npm run e2e', output: 'paging: 1 failed' }, SHA('a'));
  assert.deepEqual(fixesOf(2)([check]).found, { cause: 'check', name: 'e2e', command: 'npm run e2e', output: 'paging: 1 failed' });
  const conflict = [wanting(1, 'work', { kind: 'conflict', onto: SHA('f'), files: ['web/table.js'] }, SHA('a')), reviewed(2, SHA('a'), [])];
  assert.deepEqual(fixesOf(2)(conflict), { kind: 'run', run: 'fix', n: 3, from: SHA('a'), base: SHA('c'), found: { cause: 'conflict', onto: SHA('f'), files: ['web/table.js'] } }, 'the clean review of the merged head is stale');
  const merge = [done(1, 'work', SHA('a')), reviewed(2, SHA('a'), []), wanting(3, 'fix', { kind: 'red-merge', output: 'the full suite failed (exit 1):\nPOISON' }, SHA('b'), SHA('a')), reviewed(4, SHA('b'), [])];
  assert.deepEqual(fixesOf(2)(merge).found, { cause: 'merge', output: 'the full suite failed (exit 1):\nPOISON' });
  assert.deepEqual(fixesOf(2)([wanting(1, 'work', { kind: 'tests-red', output: 'red' }, null)]), { kind: 'run', run: 'work', n: 2, from: null }, 'no pushed head: a failure');
  for (const reason of [{ kind: 'not-ticked' }, { kind: 'time-limit' }, { kind: 'checks-red', output: 'protected files changed: .runline/work.yaml' }, { kind: 'conflict-unresolved', onto: SHA('f') }]) {
    assert.deepEqual(fixesOf(2)([wanting(1, 'work', reason, SHA('a'))]), { kind: 'run', run: 'work', n: 2, from: null }, reason.kind);
  }
});

test('3.2: the output a fix is given is the last 60 lines of what was red', () => {
  const output = Array.from({ length: 100 }, (_, i) => `line ${i + 1}`).join('\n');
  const got = fixesOf(1)([wanting(1, 'work', { kind: 'tests-red', output, command: 'npm test' }, SHA('a'))]);
  assert.deepEqual(got.found.output.split('\n'), Array.from({ length: 60 }, (_, i) => `line ${i + 41}`));
  assert.deepEqual(foundOf(wanting(1, 'work', { kind: 'not-ticked' }, SHA('a'))), null);
  assert.deepEqual(foundOf(reviewed(2, SHA('a'), ['no index'])), { cause: 'review', findings: ['no index'] });
});

test('3.2: a requeued fix runs again from its last pushed commit with what it was told, counting no round', () => {
  const lostFix = { ...requeued(2, 'fix', 'lost', SHA('a')), pushed: SHA('b') };
  const attempts = [red(1, 'work', SHA('a')), lostFix];
  assert.deepEqual(fixesOf(1)(attempts), { kind: 'run', run: 'fix', n: 3, from: SHA('b'), base: SHA('c'), found: { cause: 'tests', command: 'npm test -w db', output: 'not ok 1 - totals' } });
  assert.deepEqual(fixesOf(1)([red(1, 'work', SHA('a')), requeued(2, 'fix', 'usage', SHA('a'))]).from, SHA('a'), 'nothing pushed: from where it started');
});

test('3.1: a fix is told what was found: the command and its output, the head to merge in and the files, or the output of the merge', () => {
  const fix = (found) => instructions({ ...SPEC, kind: 'fix', branch: 'run/billing/2.2/a3', found });
  assert.match(fix({ cause: 'tests', command: 'npm test -w db', output: 'not ok 1 - totals' }), /The tests were red after the work at .*:\n\n {2}\$ npm test -w db\n {2}not ok 1 - totals\n/);
  assert.match(fix({ cause: 'check', name: 'e2e', command: 'npm run e2e', output: 'paging: 1 failed' }), /The check e2e was red after the work at .*:\n\n {2}\$ npm run e2e\n {2}paging: 1 failed\n/);
  const conflict = fix({ cause: 'conflict', onto: SHA('f'), files: ['web/table.js', 'web/index.txt'] });
  assert.match(conflict, new RegExp(`git merge ${SHA('f')}`));
  assert.match(conflict, /- web\/table\.js\n- web\/index\.txt/);
  assert.match(conflict, /the runner checks that it is in your history/);
  assert.match(fix({ cause: 'merge', output: 'the full suite failed (exit 1):\nPOISON is refused' }), /red once merged into the integration branch:\n\n {2}the full suite failed \(exit 1\):\n {2}POISON is refused\n/);
  assert.match(fix({ cause: 'review', findings: ['no index'] }), /- no index/);
});

test('3.1: the spec of a fix carries what was found, a review fix included, and the named checks of its task with their commands', () => {
  const work = { ...WORK, tests: { ...WORK.tests, named: { e2e: 'npm run e2e' } } };
  const item = { ...ITEM, checks: ['e2e'] };
  const found = { cause: 'tests', command: 'npm test -w db', output: 'red' };
  const fix = specOf({ item, run: { run: 'fix', n: 3, from: SHA('a'), base: SHA('c'), found }, project: { ...PROJECT, work }, numbers: [], account: null });
  assert.deepEqual([fix.found, fix.findings, fix.checks], [found, [], [{ name: 'e2e', command: 'npm run e2e' }]]);
  const review = specOf({ item: ITEM, run: { run: 'fix', n: 3, from: SHA('a'), base: SHA('c'), findings: ['no index'] }, project: PROJECT, numbers: [], account: null });
  assert.deepEqual([review.found, review.findings, review.checks], [{ cause: 'review', findings: ['no index'] }, ['no index'], []]);
  assert.equal(specOf({ item: ITEM, run: { run: 'work', n: 1, from: null }, project: PROJECT, numbers: [], account: null }).found, null);
});

test('3.1: the runner\'s verdict keeps the pushed head of a failure after the tick, and none before it', () => {
  assert.deepEqual(verdict({ ...PROVED, testsGreen: false, testsOutput: 'red', testsCommand: 'npm test -w db' }), { state: 'failed', reason: { kind: 'tests-red', output: 'red', command: 'npm test -w db' }, head: SHA('e') });
  assert.deepEqual(verdict({ ...PROVED, checkRed: { name: 'e2e', command: 'npm run e2e', output: '1 failed' } }), { state: 'failed', reason: { kind: 'named-check-red', name: 'e2e', command: 'npm run e2e', output: '1 failed' }, head: SHA('e') });
  assert.deepEqual(verdict({ ...PROVED, ticked: false }), { state: 'failed', reason: { kind: 'not-ticked' } }, 'before the tick: no head to fix from');
  assert.deepEqual(verdict({ ...PROVED, testsGreen: false, testsOutput: 'red', pushed: false }), { state: 'failed', reason: { kind: 'tests-red', output: 'red' } }, 'not pushed: no head');
  assert.deepEqual(verdict({ ...PROVED, unmerged: SHA('f') }), { state: 'failed', reason: { kind: 'conflict-unresolved', onto: SHA('f') } });
});
