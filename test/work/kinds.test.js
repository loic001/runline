// Script and research tasks (runline-runners, part Q, tasks 4.1 to 4.3): a script agent runs its
// command with no model and the runner commits what it changed with the task ticked; a research
// task writes its document and nothing else. The runner on a real repository, the policy pure.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRunner } from '../../src/work/attempt.js';
import { failWords, instructions, nextRun, specOf } from '../../src/work/core/attempts.js';
import { readWork } from '../../src/work/core/work-file.js';
import { researchPath, researchProof } from '../../src/work/core/evidence.js';
import { clock } from '../../src/work/clock.js';
import { ORDERS } from './fakes/messages.js';
import { PROTOCOL, parseReport } from '../../src/work/core/protocol.js';
import { fakeRepo, tasksMd } from './fakes/repo.js';

const temp = (name) => mkdtempSync(join(tmpdir(), `runline-${name}-`));
const SHA = (c) => c.repeat(40);

/** A script on disk: `body` lines of sh, run as `sh <file>`. */
function script(body) {
  const file = join(temp('script'), 'gen.sh');
  writeFileSync(file, `${body.join('\n')}\n`);
  return file;
}

/** The order of a script agent until part P builds it from the runner table: its argv runs as `command` too. */
const scriptAgent = (file) => ({ name: 'codegen', runner: 'script', model: null, effort: null, argv: ['sh', file] });

/** A spec on a fresh repository whose change billing has 2.2 open; `agent` a script agent by default. */
function specOn(repo, file, more = {}) {
  repo.write({ 'openspec/changes/billing/tasks.md': tasksMd([['2. Store', ['2.1 Make the table', true], ['2.2 Fill the table [agent: codegen]', false]]]) });
  const from = repo.commit('billing: tasks', repo.integration);
  repo.git('push', '-q', 'origin', repo.integration);
  return {
    ...ORDERS.run[0], repo: repo.remote, from, command: `sh ${file}`, agent: scriptAgent(file),
    tests: { full: 'true', folders: { 'packages/db': 'test ! -e packages/db/RED' } }, timeLimitMs: 60_000, base: null, findings: [], ...more,
  };
}

const ended = async (runner, id, ms = 30_000) => {
  const end = Date.now() + ms;
  for (;;) {
    const got = runner.report().find((r) => r.id === id);
    if (got && got.state !== 'running' && !runner.running().includes(id)) return got;
    if (Date.now() > end) throw new Error(`${id} never ended: ${JSON.stringify(got)}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
};

const runnerOn = () => createRunner({ clock, folder: temp('machine'), env: { PATH: process.env.PATH } });
const LIMIT_LINE = JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: 2_000_000_000 } });
const USAGE_LINE = JSON.stringify({ type: 'result', total_cost_usd: 1.5, usage: { input_tokens: 10, output_tokens: 20 } });

test('4.1: a script that ends 0 has what it changed committed by the runner, its title the subject, its task ticked in that commit, then the owned tests', async () => {
  const runner = runnerOn();
  const repo = fakeRepo();
  const file = script(['mkdir -p packages/db', 'echo "export const client = 1;" > packages/db/client.js', `echo '${USAGE_LINE}'`, `echo '${LIMIT_LINE}'`, 'exit 0']);
  const spec = specOn(repo, file);
  runner.start(spec);
  const got = await ended(runner, spec.id);
  assert.equal(got.state, 'done', JSON.stringify(got));
  repo.git('fetch', '-q', 'origin');
  const branch = `origin/${spec.branch}`;
  assert.equal(got.head, repo.git('rev-parse', branch));
  assert.equal(repo.git('rev-parse', `${branch}^`), spec.from, 'one commit, made by the runner');
  assert.equal(repo.git('log', '-1', '--format=%s', branch), 'Fill the table');
  assert.deepEqual(repo.git('diff', '--name-only', spec.from, branch).split('\n').sort(), ['openspec/changes/billing/tasks.md', 'packages/db/client.js']);
  assert.match(repo.git('show', `${branch}:openspec/changes/billing/tasks.md`), /^- \[x\] 2\.2 Fill the table \[agent: codegen\]$/m, 'its line ticked, its tag kept');
  assert.deepEqual(runner.usage(), [], 'a script reports no usage: what it prints is not read as an agent stream');
});

test('4.1: a script that ends 2 is a failure with its code, and nothing is committed or pushed', async () => {
  const runner = runnerOn();
  const repo = fakeRepo();
  const spec = specOn(repo, script(['mkdir -p packages/db', 'echo half > packages/db/client.js', 'exit 2']));
  runner.start(spec);
  const got = await ended(runner, spec.id);
  assert.deepEqual([got.state, got.reason], ['failed', { kind: 'exit', code: 2 }]);
  assert.equal(repo.git('ls-remote', repo.remote, spec.branch), '', 'no branch: nothing was committed');
});

test('4.1: a script that changes a protected file fails as any agent does', async () => {
  const runner = runnerOn();
  const repo = fakeRepo({ files: { '.runline/work.yaml': 'version: 1\n' } });
  const spec = specOn(repo, script(['echo "agents: {}" >> .runline/work.yaml', 'exit 0']));
  runner.start(spec);
  const got = await ended(runner, spec.id);
  assert.deepEqual([got.state, got.reason.kind], ['failed', 'checks-red']);
  assert.match(got.reason.output, /protected files changed: \.runline\/work\.yaml/);
});

test('4.1: a script that changes nothing fails no-commit; one whose files fail the owned tests is red with the head kept', async () => {
  const runner = runnerOn();
  const idle = specOn(fakeRepo(), script(['exit 0']));
  runner.start(idle);
  assert.deepEqual((await ended(runner, idle.id)).reason, { kind: 'no-commit' });
  const other = runnerOn(); // one repository per machine folder: the clone of atlas is the first one's
  const red = specOn(fakeRepo(), script(['mkdir -p packages/db', 'echo x > packages/db/RED']));
  other.start(red);
  const got = await ended(other, red.id);
  assert.deepEqual([got.state, got.reason.kind, got.reason.command], ['failed', 'tests-red', 'test ! -e packages/db/RED']);
  assert.match(got.head, /^[0-9a-f]{40}$/);
});

// ---------------------------------------------------------------- the policy

const attempt = (n, kind, life, more = {}) => ({ id: `atlas/billing/2.2/a${n}`, item: 'atlas/billing/2.2', n, kind, machine: 'alpha', branch: kind === 'review' ? null : `run/billing/2.2/a${n}`, from: SHA('0'), orderedAt: n, life, pushed: null, spec: null, ...more });
const done = (head) => ({ state: 'done', endedAt: 5, head });
const scriptSpec = { agent: scriptAgent('gen.sh') };

test('4.1: after a script, the item goes to the merge with no review attempt; any other agent is still reviewed', () => {
  const ran = attempt(1, 'work', done(SHA('a')), { spec: scriptSpec });
  assert.deepEqual(nextRun({ attempts: [ran], control: null, allowed: 3, fixes: 2 }), { kind: 'merge', attempt: ran.id });
  const claude = attempt(1, 'work', done(SHA('a')), { spec: { agent: { name: 'careful', runner: 'claude', model: 'opus', effort: 'high', argv: ['claude'] } } });
  assert.deepEqual(nextRun({ attempts: [claude], control: null, allowed: 3, fixes: 2 }), { kind: 'run', run: 'review', n: 2, from: SHA('a'), base: SHA('0') });
  assert.equal(nextRun({ attempts: [attempt(1, 'work', done(SHA('a')))], control: null, allowed: 3, fixes: 2 }).run, 'review', 'a v1 order (no agent) is reviewed as before');
  // red tests after a script: a fix from its head, and that fix, done, merges unreviewed too
  const red = attempt(1, 'work', { state: 'failed', endedAt: 5, reason: { kind: 'tests-red', output: 'red', command: 'npm test' }, head: SHA('b') }, { spec: scriptSpec });
  assert.equal(nextRun({ attempts: [red], control: null, allowed: 3, fixes: 2 }).run, 'fix');
  const fixed = attempt(2, 'fix', done(SHA('c')), { spec: scriptSpec });
  assert.deepEqual(nextRun({ attempts: [red, fixed], control: null, allowed: 3, fixes: 2 }), { kind: 'merge', attempt: fixed.id });
});

// ---------------------------------------------------------------- research

const DOC = researchPath('billing', '2.2');
const TASKS = 'openspec/changes/billing/tasks.md';
const clean = { path: DOC, changed: [DOC, TASKS], added: true, empty: false, ticked: true, tasksFile: TASKS };

test('4.2: a research attempt proves itself by its new document, its tick and nothing else changed', () => {
  assert.equal(DOC, 'openspec/changes/billing/research/2.2.md');
  assert.equal(researchProof(clean), null);
  assert.deepEqual(researchProof({ ...clean, changed: [DOC, TASKS, 'apps/web/src/billing/table.js', 'README.md'] }), { kind: 'research-scope', files: ['apps/web/src/billing/table.js', 'README.md'] });
  assert.deepEqual(researchProof({ ...clean, ticked: false }), { kind: 'not-ticked' });
  assert.deepEqual(researchProof({ ...clean, ticked: false, changed: [DOC, TASKS] }).kind, 'not-ticked', 'a task list changed beyond its tick is not its tick');
  const empty = { kind: 'research-empty', path: DOC };
  assert.deepEqual(researchProof({ ...clean, added: false }), empty, 'a document that was there before is no answer');
  assert.deepEqual(researchProof({ ...clean, empty: true }), empty, 'nor is an empty one');
  assert.deepEqual(researchProof({ ...clean, changed: [TASKS], added: false, empty: true }), empty, 'nor a missing one');
  assert.equal(failWords(empty), 'a research task left no new document at openspec/changes/billing/research/2.2.md, or an empty one');
  const sent = { v: PROTOCOL, kind: 'report', machine: 'alpha', sentAt: 1, metrics: null, attempts: [{ id: 'atlas/billing/2.2/a1', state: 'failed', endedAt: 1, reason: empty }], usage: [], logs: [] };
  assert.deepEqual(parseReport(JSON.stringify(sent), 'alpha').report.attempts[0].reason, empty, 'it crosses the wire');
});

test('4.2: the spec of a research task names its document; any other task names none', () => {
  const work = readWork(['version: 1', 'project: atlas', 'integration: integ/main', 'run: [billing]', 'tests:', '  full: npm test', 'agents:', '  timeLimit: 30m'].join('\n') + '\n').work;
  const project = { folder: '/srv/atlas', remote: 'git@git.example:atlas.git', integrationHead: SHA('c'), work, problems: [], tasks: {}, numberedFiles: {}, rules: '' };
  const item = { id: 'atlas/billing/2.2', project: 'atlas', change: 'billing', task: '2.2', group: '2', title: 'Find which totals the old page rounds', folders: [], numbered: [], rank: 0, wait: null, checks: [], research: true };
  assert.equal(specOf({ item, run: { run: 'work', n: 1, from: null }, project, numbers: [], account: null }).research, DOC);
  assert.equal(specOf({ item: { ...item, research: false }, run: { run: 'work', n: 1, from: null }, project, numbers: [], account: null }).research, null);
  assert.equal(specOf({ item: { ...item, research: undefined }, run: { run: 'work', n: 1, from: null }, project, numbers: [], account: null }).research, null);
});

/** An agent that writes the document of 2.2, ticks 2.2 and commits; `more` lines of sh before the commit. */
const researcher = (more = []) => script([
  'mkdir -p openspec/changes/billing/research',
  `printf '%s\\n' "# Totals" "The old page rounds each line, then the sum." > ${DOC}`,
  `sed -i.bak 's/^- \\[ \\] 2\\.2 /- [x] 2.2 /' ${TASKS} && rm ${TASKS}.bak`,
  ...more,
  'git add -A && git -c user.name=agent -c user.email=agent@atlas.example -c commit.gpgsign=false commit -q -m research',
]);

test('4.2: a clean research attempt is done with no test run; one that touches code fails with its files', async () => {
  const runner = runnerOn();
  const repo = fakeRepo();
  // the owned tests are red: a research attempt never runs them
  const spec = specOn(repo, researcher(), { agent: null, research: DOC, folders: [], tests: { full: 'echo ran > /dev/stderr; exit 1', folders: {} } });
  runner.start(spec);
  const got = await ended(runner, spec.id);
  assert.equal(got.state, 'done', JSON.stringify(got));
  repo.git('fetch', '-q', 'origin');
  assert.match(repo.git('show', `origin/${spec.branch}:${DOC}`), /rounds each line/);
  const other = runnerOn();
  const code = specOn(fakeRepo(), researcher(['mkdir -p apps/web/src/billing', 'echo x > apps/web/src/billing/table.js']), { agent: null, research: DOC, folders: [] });
  other.start(code);
  const red = await ended(other, code.id);
  assert.deepEqual([red.state, red.reason], ['failed', { kind: 'research-scope', files: ['apps/web/src/billing/table.js'] }]);
  assert.equal(failWords(red.reason), 'a research task changed files other than its document: apps/web/src/billing/table.js');
});
