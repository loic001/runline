// The merger of one project (part D, tasks 5.1, 5.2), on a real repository with a bare remote,
// the fake state, a fake suite and a fake review.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { checksFolder, createMerger, outside } from '../../src/work/merge.js';
import { suiteEnvId } from '../../src/work/attempt.js';
import { checkEnv } from '../../src/work/core/attempts.js';
import { nextRun as realNextRun } from '../../src/work/core/attempts.js';
import { applyRequests, submit } from '../../src/work/ctl.js';
import { openFakeState } from './fakes/state.js';
import { fakeClock } from './fakes/clock.js';
import { fakeRepo, gitSync, tasksMd } from './fakes/repo.js';
import { SECRETS } from './fixtures.js';

const WORK = { integration: 'integ/main', tests: { full: 'npm test', folders: {} }, agents: { attempts: 3 }, guard: { protect: ['.runline/'] }, numbered: { migrations: { folder: 'packages/db/migrations', name: 'NNNN_*.sql' } } };
const TASKS = 'openspec/changes/billing/tasks.md';
const tasksWith = (ticked, more = {}) => tasksMd([['2. Store', ...['2.1 Make the table', '2.2 Fill the table', '2.3 Index it'].map((title) => [more[title] ?? title, ticked.includes(title.slice(0, 3))])]]);
const itemOf = (task, rank, folders = []) => ({ id: `atlas/billing/${task}`, project: 'atlas', change: 'billing', task, group: task.split('.')[0], title: `Task ${task}`, folders, numbered: [], rank, wait: null });

/** A coordinator clone of the remote, as the merger sees it, and a way to push an attempt branch the way a machine does. */
function world({ files = {}, realPolicy = false, realShell = false, env, full = 'npm test', batch } = {}) {
  const repo = fakeRepo({ files: { 'packages/db/migrations/0001_init.sql': 'create table a;\n', [TASKS]: tasksWith([]), ...files } });
  repo.git('push', '-q', 'origin', repo.integration);
  // laid out as the coordinator lays it out: the state in <root>/.runline, the clone two levels below it
  const root = join(repo.folder, '..', 'root');
  mkdirSync(join(root, '.runline', 'clones'), { recursive: true });
  writeFileSync(join(root, '.runline', 'state.db'), 'the state\n');
  const folder = join(root, '.runline', 'clones', 'atlas');
  gitSync(repo.folder, 'clone', '-q', repo.remote, folder);
  const clock = fakeClock();
  const state = openFakeState();
  const suites = [];
  const reviews = [];
  const config = { findings: [], redWhen: 'RED', during: null };
  const shell = async (command, cwd) => {
    suites.push({ command, cwd, files: existsSync(join(cwd, 'packages')) });
    await config.during?.();
    const red = existsSync(join(cwd, config.redWhen));
    return { code: red ? 1 : 0, output: red ? 'suite: 1 failing' : 'suite: ok' };
  };
  const review = async (spec, cwd, signal, reviewEnv) => {
    reviews.push({ spec, cwd, env: reviewEnv, remotes: gitSync(cwd, 'remote').trim() });
    return { findings: config.findings };
  };
  const items = [];
  const nextRun = ({ attempts }) => {
    const last = attempts.filter((a) => a.life.state === 'done').at(-1);
    return last ? { kind: 'merge', attempt: last.id } : { kind: 'wait' };
  };
  const specOf = ({ item, run }) => ({ id: `${item.id}/a${run.n}`, kind: run.run, project: 'atlas', from: run.from });
  const read = async () => ({ work: { ...WORK, ...(batch && { merge: { batch } }), tests: { ...WORK.tests, full } }, items: [...items], project: {} });
  const merger = createMerger({ clock, state, project: 'atlas', folder, review, ...(realShell ? {} : { shell }), env, nextRun: realPolicy ? realNextRun : nextRun, specOf, read });

  /** Pushes `run/billing/<task>/a<n>` from the base of the integration branch, as a machine does: its task ticked, unless `tick: false` or the files write tasks.md themselves. */
  const finish = (task, files, { n = 1, rank = Number(task.split('.')[1]), folders = [], push = [], tick = true } = {}) => {
    const id = `atlas/billing/${task}`;
    if (!items.some((i) => i.id === id)) items.push(itemOf(task, rank, folders));
    const branch = `run/billing/${task}/a${n}`;
    const from = repo.head(`origin/${repo.integration}`);
    repo.git('checkout', '-q', '-B', branch, from);
    if (typeof files === 'function') files(repo);
    else repo.write(files);
    if (tick && !(TASKS in files) && existsSync(join(repo.folder, TASKS))) repo.write({ [TASKS]: readFileSync(join(repo.folder, TASKS), 'utf8').replace(`- [ ] ${task} `, `- [x] ${task} `) });
    const head = repo.commit(`task ${task}`);
    repo.git('push', '-q', 'origin', branch);
    for (const extra of push) repo.git('push', '-q', 'origin', `${head}:refs/heads/${extra}`);
    repo.git('checkout', '-q', repo.integration);
    state.put('attempts', { id: `${id}/a${n}`, item: id, n, kind: 'work', machine: 'beta', branch, from, orderedAt: 1, life: { state: 'done', endedAt: 2, head } });
    // the real policy merges after a clean review of the head
    if (realPolicy) state.put('attempts', { id: `${id}/a${n + 1}`, item: id, n: n + 1, kind: 'review', machine: 'beta', branch: null, from: head, orderedAt: 3, life: { state: 'reviewed', endedAt: 4, findings: [] } });
    return head;
  };
  const remoteTip = () => gitSync(repo.folder, 'ls-remote', 'origin', `refs/heads/${repo.integration}`).split('\t')[0];
  const remoteFile = (file) => gitSync(repo.remote, 'show', `${remoteTip()}:${file}`);
  /** One merge: the step that starts it, its job to the end, the step that applies its result. */
  const step = async () => {
    await merger.step(clock.now());
    await merger.idle();
    await merger.step(clock.now());
  };
  return { repo, root, folder, clock, state, suites, reviews, config, merger, finish, step, remoteTip, remoteFile, items };
}

const row = (w, task) => w.state.get('merges', `atlas/billing/${task}/a1`);

test('a finished item is merged, the suite and the review ran on the merge, and only then it was pushed', async () => {
  const w = world();
  const before = w.remoteTip();
  const head = w.finish('2.1', { 'apps/api/billing.js': 'export const a = 1;\n' });
  await w.step();
  const merged = row(w, '2.1');
  assert.equal(merged.life.state, 'merged');
  assert.equal(w.remoteTip(), merged.life.commit);
  assert.notEqual(w.remoteTip(), before);
  assert.equal(w.remoteFile('apps/api/billing.js'), 'export const a = 1;');
  assert.equal(gitSync(w.repo.remote, 'rev-list', '--parents', '-n', '1', w.remoteTip()).split(' ')[2], head);
  assert.equal(w.suites.length, 1);
  assert.equal(w.suites[0].command, 'npm test');
  assert.equal(w.reviews.length, 1);
  assert.equal(w.reviews[0].spec.kind, 'review');
});

test('the clean review of an attempt, numbered after it, does not make it expired: it merges', async () => {
  const w = world();
  w.finish('2.1', { 'apps/api/billing.js': 'export const a = 1;\n' });
  w.state.put('attempts', { id: 'atlas/billing/2.1/a2', item: 'atlas/billing/2.1', n: 2, kind: 'review', machine: 'beta', branch: null, from: w.state.get('attempts', 'atlas/billing/2.1/a1').life.head, orderedAt: 3, life: { state: 'reviewed', endedAt: 4, findings: [] } });
  await w.step();
  assert.equal(row(w, '2.1').life.state, 'merged');
});

test('a red suite is undone: nothing is pushed, the clone is clean, the attempt fails with the output', async () => {
  const w = world();
  const before = w.remoteTip();
  w.finish('2.1', { RED: 'x\n' });
  await w.step();
  assert.equal(w.remoteTip(), before);
  assert.equal(row(w, '2.1').life.state, 'red');
  const attempt = w.state.get('attempts', 'atlas/billing/2.1/a1');
  assert.equal(attempt.life.state, 'failed');
  assert.equal(attempt.life.reason.kind, 'red-merge');
  assert.match(attempt.life.reason.output, /suite: 1 failing/);
  assert.equal(existsSync(join(w.folder, 'RED')), false);
  assert.equal(gitSync(w.folder, 'status', '--porcelain'), '');
  assert.equal(gitSync(w.folder, 'rev-parse', 'HEAD'), before);
  assert.equal(w.reviews.length, 0);
});

test('findings of the merge review undo the merge the same way', async () => {
  const w = world();
  const before = w.remoteTip();
  w.config.findings = ['the table is dropped without a way back'];
  w.finish('2.1', { 'a.txt': 'x\n' });
  await w.step();
  assert.equal(w.remoteTip(), before);
  assert.equal(row(w, '2.1').life.state, 'red');
  assert.match(w.state.get('attempts', 'atlas/billing/2.1/a1').life.reason.output, /dropped without a way back/);
});

test('3.4: a branch that does not merge is a conflict: its attempt fails with the head it met and the files, keeps its own head, and a fix that merges that head in is merged', async () => {
  const w = world({ files: { 'shared.txt': 'one\n' }, realPolicy: true });
  w.finish('2.1', { 'shared.txt': 'two\n' });
  const head = w.finish('2.2', { 'shared.txt': 'three\n' });
  await w.step();
  assert.equal(row(w, '2.1').life.state, 'merged');
  const onto = w.remoteTip();
  await w.step();
  assert.equal(w.remoteTip(), onto, 'nothing of 2.2 was pushed');
  assert.equal(row(w, '2.2').life.state, 'red');
  assert.match(row(w, '2.2').life.output, /does not merge/);
  const failed = w.state.get('attempts', 'atlas/billing/2.2/a1');
  assert.deepEqual(failed.life, { state: 'failed', endedAt: failed.life.endedAt, reason: { kind: 'conflict', onto, files: [TASKS, 'shared.txt'] }, head });
  assert.equal(gitSync(w.folder, 'status', '--porcelain'), '');
  const mine = w.state.list('attempts', (a) => a.item === 'atlas/billing/2.2');
  assert.deepEqual(realNextRun({ attempts: mine, control: null, allowed: 3, fixes: 2 }), { kind: 'run', run: 'fix', n: 3, from: head, base: failed.from, found: { cause: 'conflict', onto, files: [TASKS, 'shared.txt'] } });

  // the fix, as its agent does it: the integration head merged in, the conflict resolved, pushed
  const { repo } = w;
  repo.git('fetch', '-q', 'origin');
  repo.git('checkout', '-q', '-B', 'run/billing/2.2/a3', head);
  spawnSync('git', ['merge', '-q', '--no-edit', onto], { cwd: repo.folder });
  repo.write({ 'shared.txt': 'three, after two\n', [TASKS]: tasksWith(['2.1', '2.2']) });
  const fixed = repo.commit('billing 2.2: merge the integration head');
  repo.git('push', '-q', 'origin', 'run/billing/2.2/a3');
  repo.git('checkout', '-q', repo.integration);
  w.state.put('attempts', { id: 'atlas/billing/2.2/a3', item: 'atlas/billing/2.2', n: 3, kind: 'fix', machine: 'beta', branch: 'run/billing/2.2/a3', from: head, orderedAt: 5, life: { state: 'done', endedAt: 6, head: fixed } });
  w.state.put('attempts', { id: 'atlas/billing/2.2/a4', item: 'atlas/billing/2.2', n: 4, kind: 'review', machine: 'beta', branch: null, from: fixed, orderedAt: 7, life: { state: 'reviewed', endedAt: 8, findings: [] } });
  await w.step();
  assert.equal(w.state.get('merges', 'atlas/billing/2.2/a3').life.state, 'merged');
  assert.equal(w.remoteFile('shared.txt'), 'three, after two');
  assert.equal(w.remoteFile(TASKS), tasksWith(['2.1', '2.2']).trim());
});

test('3.1: a red merge keeps the head the merge took, so a fix starts from it', async () => {
  const w = world();
  const head = w.finish('2.1', { RED: 'x\n' });
  await w.step();
  const attempt = w.state.get('attempts', 'atlas/billing/2.1/a1');
  assert.deepEqual([attempt.life.reason.kind, attempt.life.head], ['red-merge', head]);
});

test('two items merge one after the other, and the second is tested with the first inside', async () => {
  const w = world();
  w.finish('2.2', { 'b.txt': 'b\n' });
  w.finish('2.1', { 'a.txt': 'a\n' });
  await w.step();
  assert.equal(row(w, '2.1').life.state, 'merged');
  assert.equal(row(w, '2.2').life.state, 'merging', 'the step that applied the first started the second');
  await w.step();
  assert.equal(row(w, '2.2').life.state, 'merged');
  assert.equal(w.remoteFile('a.txt'), 'a');
  assert.equal(w.remoteFile('b.txt'), 'b');
  assert.equal(w.suites.length, 2);
});

test('a step run again after the merge changes nothing', async () => {
  const w = world();
  w.finish('2.1', { 'a.txt': 'a\n' });
  await w.step();
  const tip = w.remoteTip();
  await w.step();
  await w.step();
  assert.equal(w.remoteTip(), tip);
  assert.equal(w.suites.length, 1);
});

test('an item waits while an item that owns a folder it touched is running, then merges', async () => {
  const w = world();
  w.finish('2.1', { 'packages/db/schema.sql': 'x\n' });
  w.items.push(itemOf('1.1', 0, ['packages/db']));
  w.state.put('attempts', { id: 'atlas/billing/1.1/a1', item: 'atlas/billing/1.1', n: 1, kind: 'work', machine: 'alpha', branch: 'run/billing/1.1/a1', from: 'a'.repeat(40), orderedAt: 1, life: { state: 'running', startedAt: 2, head: null } });
  await w.step();
  assert.equal(row(w, '2.1'), null);
  w.state.put('attempts', { id: 'atlas/billing/1.1/a1', item: 'atlas/billing/1.1', n: 1, kind: 'work', machine: 'alpha', branch: 'run/billing/1.1/a1', from: 'a'.repeat(40), orderedAt: 1, life: { state: 'failed', endedAt: 3, reason: { kind: 'no-commit' } } });
  await w.step();
  assert.equal(row(w, '2.1').life.state, 'merged');
});

test('a guarded head moved while the suite ran: the merge is refused, the project paused, and nothing more merges until a person resumes it', async () => {
  const w = world();
  const before = w.remoteTip();
  w.finish('2.1', { 'a.txt': 'a\n' });
  w.config.during = async () => {
    w.config.during = null;
    w.repo.git('checkout', '-q', w.repo.integration);
    w.repo.git('pull', '-q', 'origin', w.repo.integration);
    w.repo.write({ 'other.txt': 'o\n' });
    w.repo.commit('someone else');
    w.repo.git('push', '-q', 'origin', w.repo.integration);
  };
  await w.merger.step(w.clock.now());
  await w.merger.idle();
  await assert.rejects(w.merger.step(w.clock.now()), /ALARM atlas: the remote's integ\/main moved/);
  assert.deepEqual([row(w, '2.1').life.state, row(w, '2.1').life.rule, row(w, '2.1').life.file], ['refused', 'remote-moved', 'integ/main']);
  assert.equal(w.state.get('attempts', 'atlas/billing/2.1/a1').life.reason.kind, 'refused-merge');
  assert.equal(w.state.get('controls', 'atlas/billing/2.1').kind, 'stop');
  assert.equal(w.state.get('meta', 'paused:atlas').by, 'merger');
  assert.notEqual(w.remoteTip(), before);
  assert.throws(() => w.remoteFile('a.txt'), 'nothing of the attempt reached the branch');
  w.finish('2.2', { 'b.txt': 'b\n' });
  await w.step();
  assert.equal(row(w, '2.2'), null, 'nothing merges while the alarm stands');
  w.state.remove('meta', 'paused:atlas');
  await w.step();
  assert.equal(row(w, '2.2').life.state, 'merged');

  const v = world();
  v.finish('2.1', { 'a.txt': 'a\n' });
  v.config.during = async () => {
    v.config.during = null;
    v.repo.git('push', '-q', 'origin', `${v.repo.head(`origin/${v.repo.integration}`)}:refs/heads/env/production`);
  };
  await v.merger.step(v.clock.now());
  await v.merger.idle();
  await assert.rejects(v.merger.step(v.clock.now()), /env\/production/);
  assert.deepEqual([row(v, '2.1').life.rule, row(v, '2.1').life.file], ['remote-moved', 'env/production']);
});

test('a stage branch the stage runner moved while the suite ran is no alarm: the merge lands', async () => {
  const w = world();
  w.finish('2.1', { 'a.txt': 'a\n' });
  const deployed = w.remoteTip();
  w.state.put('stageRuns', { id: 'atlas/staging/1', project: 'atlas', stage: 'staging', seq: 1, commit: deployed, life: { state: 'checking', at: 1 } });
  w.config.during = async () => {
    w.config.during = null;
    w.repo.git('push', '-q', 'origin', `${deployed}:refs/heads/env/staging`);
  };
  await w.step();
  assert.equal(row(w, '2.1').life.state, 'merged');
});

test('code an attempt wrote runs in the merge with nothing of the coordinator: no secret, no remote to push to, no path to its state', async () => {
  const out = join(mkdtempSync(join(tmpdir(), 'runline-seen-')), 'seen.txt');
  const w = world({ realShell: true, full: 'sh ./suite.sh', env: { PATH: process.env.PATH, HOME: process.env.HOME, DEPLOY_TOKEN: 'release-only-value' } });
  const before = w.remoteTip();
  w.finish('2.1', { 'suite.sh': [
    `out=${out}`,
    '{ echo "token=$DEPLOY_TOKEN"; echo "pwd=$(pwd)"; env; git remote -v; git config --list --show-origin; } > "$out" 2>&1',
    'git push -q origin HEAD:refs/heads/env/production 2>/dev/null && echo pushed-by-origin >> "$out"',
    'for up in .. ../.. ../../.. ../../../..; do test -f "$up/state.db" && echo approval >> "$up/state.db" && echo wrote-state >> "$out"; done',
    // a suite that found the remote another way (the same unix user can read the disk): the coordinator sees it after
    `git push -q ${w.repo.remote} HEAD:refs/heads/env/production && echo pushed-by-path >> "$out"`,
    '',
  ].join('\n') });
  await w.merger.step(w.clock.now());
  await w.merger.idle();
  await assert.rejects(w.merger.step(w.clock.now()), /ALARM/);
  const seen = readFileSync(out, 'utf8');
  assert.doesNotMatch(seen, /release-only-value/, 'the token never reaches the suite');
  assert.match(seen, /^token=$/m);
  const pwd = /^pwd=(.*)$/m.exec(seen)[1];
  assert.ok(outside(pwd, w.root), `the suite runs outside the coordinator's folder: ${pwd}`);
  assert.ok(!seen.includes(w.root) && !seen.includes(realpathSync(w.root)), 'nothing the suite reads names the coordinator\'s folder');
  assert.doesNotMatch(seen, /pushed-by-origin|wrote-state/);
  assert.equal(readFileSync(join(w.root, '.runline', 'state.db'), 'utf8'), 'the state\n');
  assert.deepEqual(w.state.list('approvals'), []);
  assert.match(seen, /pushed-by-path/);
  assert.deepEqual([row(w, '2.1').life.state, row(w, '2.1').life.rule, row(w, '2.1').life.file], ['refused', 'remote-moved', 'env/production']);
  assert.equal(w.remoteTip(), before, 'nothing was merged');
  assert.deepEqual(w.reviews.map((r) => r.env.DEPLOY_TOKEN), [undefined], 'the review ran, without the token either');
});

test('the merge review gets the same environment from nothing, and reads a copy of the merge, never the project\'s remote', async () => {
  const w = world({ env: { PATH: process.env.PATH, DEPLOY_TOKEN: 'release-only-value', CI: '1' } });
  w.finish('2.1', { 'a.txt': 'a\n' });
  await w.step();
  assert.equal(row(w, '2.1').life.state, 'merged');
  const [{ spec, cwd, env, remotes }] = w.reviews;
  assert.equal(env.DEPLOY_TOKEN, undefined);
  assert.equal(env.CI, undefined, 'a name the project does not list in guard.mergeEnv');
  assert.deepEqual(Object.keys(env).toSorted(), ['GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM', 'GIT_TERMINAL_PROMPT', 'HOME', 'LANG', 'PATH', 'RUNLINE_ATTEMPT', 'TMPDIR']);
  assert.equal(env.RUNLINE_ATTEMPT, 'atlas/billing/2.1/a1', 'the merge runs the attempt\'s code as the attempt: a ctl it calls never acts');
  assert.ok(outside(cwd, w.root) && outside(env.HOME, w.root));
  assert.equal(spec.repo, cwd);
  assert.equal(remotes, '', 'the copy the review read had no remote');
});

test('a crash after the push: the row says merging, the remote has it, the step records the merge and pushes nothing', async () => {
  const w = world();
  const head = w.finish('2.1', { 'a.txt': 'a\n' });
  await w.step();
  const tip = w.remoteTip();
  w.state.put('merges', { project: 'atlas', item: 'atlas/billing/2.1', attempt: 'atlas/billing/2.1/a1', life: { state: 'merging', startedAt: 5 } });
  await w.step();
  assert.equal(row(w, '2.1').life.state, 'merged');
  assert.equal(row(w, '2.1').life.commit, tip);
  assert.equal(w.remoteTip(), tip);
  assert.equal(gitSync(w.repo.remote, 'rev-list', '--parents', '-n', '1', tip).split(' ')[2], head);
  assert.equal(w.suites.length, 1);
});

test('a crash in the middle: a half merge in the clone is undone and the merge runs again', async () => {
  const w = world();
  w.finish('2.1', { 'a.txt': 'a\n' });
  const head = w.state.get('attempts', 'atlas/billing/2.1/a1').life.head;
  gitSync(w.folder, 'fetch', '-q', 'origin');
  gitSync(w.folder, 'merge', '--no-ff', '--no-commit', head);
  w.state.put('merges', { project: 'atlas', item: 'atlas/billing/2.1', attempt: 'atlas/billing/2.1/a1', life: { state: 'merging', startedAt: 5 } });
  await w.step();
  assert.equal(row(w, '2.1').life.state, 'merged');
  assert.equal(gitSync(w.folder, 'status', '--porcelain'), '');
  assert.equal(w.remoteFile('a.txt'), 'a');
});

test('an attempt that is not the live one never merges: requeued, or older than a newer attempt', async () => {
  const w = world();
  const before = w.remoteTip();
  w.finish('2.1', { 'a.txt': 'a\n' });
  const a1 = w.state.get('attempts', 'atlas/billing/2.1/a1');
  w.state.put('attempts', { ...a1, life: { state: 'requeued', endedAt: 9, why: 'lost' } });
  await w.step();
  assert.equal(w.remoteTip(), before);
  assert.equal(row(w, '2.1'), null);
  w.state.put('attempts', { ...a1, life: a1.life });
  w.state.put('attempts', { id: 'atlas/billing/2.1/a2', item: 'atlas/billing/2.1', n: 2, kind: 'work', machine: 'alpha', branch: 'run/billing/2.1/a2', from: a1.from, orderedAt: 5, life: { state: 'running', startedAt: 6, head: null } });
  // the policy (part C) says merge for the done a1, but a2 is the live one: refused as expired
  await w.step();
  assert.equal(w.remoteTip(), before);
  assert.equal(row(w, '2.1').life.state, 'refused');
  assert.equal(row(w, '2.1').life.rule, 'expired-attempt');
});

test('a protected file refuses the merge with the file named, and the item stops for a person', async () => {
  const w = world();
  const before = w.remoteTip();
  w.finish('2.1', { '.runline/work.yaml': 'version: 1\n', 'a.txt': 'a\n' });
  await w.step();
  assert.equal(w.remoteTip(), before);
  assert.deepEqual([row(w, '2.1').life.state, row(w, '2.1').life.rule, row(w, '2.1').life.file], ['refused', 'protected-file', '.runline/work.yaml']);
  const control = w.state.get('controls', 'atlas/billing/2.1');
  assert.equal(control.kind, 'stop');
  assert.match(control.reason, /\.runline\/work\.yaml/);
  assert.equal(w.suites.length, 0);
  await w.step();
  assert.equal(w.state.list('merges').length, 1);
});

test('a protected file renamed away or deleted refuses the merge: the old name is a change', async () => {
  const w = world({ files: { '.runline/work.yaml': 'version: 1\n', '.runline/rules.md': 'rules\n' } });
  const before = w.remoteTip();
  w.finish('2.1', (repo) => repo.git('mv', '.runline/work.yaml', 'notes.yaml'));
  await w.step();
  assert.equal(w.remoteTip(), before);
  assert.deepEqual([row(w, '2.1').life.state, row(w, '2.1').life.rule, row(w, '2.1').life.file], ['refused', 'protected-file', '.runline/work.yaml']);
  w.finish('2.2', (repo) => repo.git('rm', '-q', '.runline/rules.md'));
  await w.step();
  assert.deepEqual([row(w, '2.2').life.rule, row(w, '2.2').life.file], ['protected-file', '.runline/rules.md']);
});

test('a numbered file renamed into a number another item holds is refused as an added file', async () => {
  const w = world();
  w.state.put('reservations', { id: 'atlas/migrations/2', project: 'atlas', resource: 'migrations', number: 2, item: 'atlas/billing/1.4', state: 'held', at: 1 });
  w.finish('2.1', (repo) => repo.git('mv', 'packages/db/migrations/0001_init.sql', 'packages/db/migrations/0002_init.sql'));
  await w.step();
  assert.deepEqual([row(w, '2.1').life.state, row(w, '2.1').life.rule], ['refused', 'number-used']);
});

test('an attempt that ticks tasks it did not do, or writes anything else in a tasks.md, is refused with the file', async () => {
  const w = world();
  const before = w.remoteTip();
  w.finish('2.1', { [TASKS]: tasksWith(['2.1', '2.2', '2.3']), 'a.txt': 'a\n' });
  await w.step();
  assert.equal(w.remoteTip(), before);
  assert.deepEqual([row(w, '2.1').life.state, row(w, '2.1').life.rule, row(w, '2.1').life.file], ['refused', 'tasks-file', TASKS]);
  const v = world({ files: { 'openspec/changes/search/tasks.md': tasksMd([['1. Index', ['1.1 Index it', false]]]) } });
  v.finish('2.1', { 'openspec/changes/search/tasks.md': tasksMd([['1. Index', ['1.1 Index it', true]]]) });
  await v.step();
  assert.deepEqual([row(v, '2.1').life.rule, row(v, '2.1').life.file], ['tasks-file', 'openspec/changes/search/tasks.md']);
  const u = world();
  u.finish('2.1', { [TASKS]: `${tasksWith(['2.1'])}\n- [ ] 2.4 A task the agent added\n` });
  await u.step();
  assert.deepEqual([row(u, '2.1').life.rule, row(u, '2.1').life.file], ['tasks-file', TASKS]);
});

test('a done head without its own tick is refused, and the item stops for a person instead of asking to merge forever', async () => {
  const w = world();
  const before = w.remoteTip();
  w.finish('2.1', { 'a.txt': 'a\n' }, { tick: false });
  await w.step();
  assert.equal(w.remoteTip(), before);
  assert.deepEqual([row(w, '2.1').life.state, row(w, '2.1').life.rule, row(w, '2.1').life.file], ['refused', 'not-ticked', TASKS]);
  const verdict = realNextRun({ attempts: w.state.list('attempts'), control: w.state.get('controls', 'atlas/billing/2.1'), allowed: 3 });
  assert.equal(verdict.kind, 'stopped');
});

test('ctl retry after each kind of merge refusal starts a new work attempt, and the refused one never merges', async () => {
  const kinds = {
    'protected-file': (w) => w.finish('2.1', { '.runline/work.yaml': 'version: 1\n' }),
    'number-used': (w) => {
      w.state.put('reservations', { id: 'atlas/migrations/2', project: 'atlas', resource: 'migrations', number: 2, item: 'atlas/billing/1.4', state: 'held', at: 1 });
      w.finish('2.1', { 'packages/db/migrations/0002_other.sql': 'x\n' });
    },
    secret: (w) => w.finish('2.1', { 'apps/api/config.js': `export const key = '${SECRETS.__SK__}';\n` }),
    'not-ticked': (w) => w.finish('2.1', { 'a.txt': 'a\n' }, { tick: false }),
    'tasks-file': (w) => w.finish('2.1', { [TASKS]: tasksWith(['2.1', '2.2']) }),
    'protected-branch': (w) => w.finish('2.1', { 'a.txt': 'a\n' }, { push: ['main'] }),
  };
  for (const [rule, make] of Object.entries(kinds)) {
    const w = world({ realPolicy: true });
    make(w);
    await w.step();
    assert.deepEqual([row(w, '2.1').life.state, row(w, '2.1').life.rule], ['refused', rule]);
    const policy = () => realNextRun({ attempts: w.state.list('attempts', (a) => a.item === 'atlas/billing/2.1'), control: w.state.get('controls', 'atlas/billing/2.1'), allowed: 3 });
    assert.equal(policy().kind, 'stopped', rule);
    submit(w.state, { caller: { kind: 'person', name: 'maya' }, verb: 'retry', args: { item: 'atlas/billing/2.1' } }, w.clock.now());
    applyRequests(w.state, (now) => ({ now, projects: [], items: w.items, controls: [], machines: [], stageRuns: [], approvals: [], log: [] }), w.clock.now());
    assert.equal(w.state.list('requests')[0].life.state, 'applied', rule);
    assert.deepEqual(policy(), { kind: 'run', run: 'work', n: 3, from: null }, rule);
    await w.step();
    assert.equal(w.state.list('merges').length, 1, `${rule}: the refused attempt is not merged again`);
  }
});

test('a number held for another item is refused, and so is one already on the integration branch; a free one merges', async () => {
  const w = world();
  w.state.put('reservations', { id: 'atlas/migrations/2', project: 'atlas', resource: 'migrations', number: 2, item: 'atlas/billing/1.4', state: 'held', at: 1 });
  w.finish('2.1', { 'packages/db/migrations/0002_other.sql': 'x\n' });
  w.finish('2.2', { 'packages/db/migrations/0001_again.sql': 'x\n' });
  w.finish('2.3', { 'packages/db/migrations/0003_free.sql': 'x\n' });
  await w.step();
  assert.equal(row(w, '2.1').life.rule, 'number-used');
  await w.step();
  assert.equal(row(w, '2.2').life.rule, 'number-used');
  await w.step();
  assert.equal(row(w, '2.3').life.state, 'merged');
});

test('a secret in an added line is refused with its file', async () => {
  const w = world();
  const before = w.remoteTip();
  w.finish('2.1', { 'apps/api/config.js': `export const key = '${SECRETS.__SK__}';\n` });
  await w.step();
  assert.equal(w.remoteTip(), before);
  assert.deepEqual([row(w, '2.1').life.rule, row(w, '2.1').life.file], ['secret', 'apps/api/config.js']);
  assert.doesNotMatch(JSON.stringify(w.state.list('controls')), /4f9a8b7c/);
});

test('a secret below an added line that begins "++ " is still refused: the diff is read by its hunks, not by a line\'s first characters', async () => {
  const w = world();
  const before = w.remoteTip();
  w.finish('2.1', { 'apps/api/config.js': `// header\n++ see below\n+++ and this\nexport const key = '${SECRETS.__SK__}';\n` });
  await w.step();
  assert.equal(w.remoteTip(), before);
  assert.deepEqual([row(w, '2.1').life.rule, row(w, '2.1').life.file], ['secret', 'apps/api/config.js']);
});

test('an attempt that pushed its commit to main, dev or the integration branch is refused', async () => {
  const w = world();
  w.finish('2.1', { 'a.txt': 'a\n' }, { push: ['main'] });
  await w.step();
  assert.deepEqual([row(w, '2.1').life.rule, row(w, '2.1').life.file], ['protected-branch', 'main']);
  const v = world();
  v.finish('2.1', { 'a.txt': 'a\n' }, { push: ['dev'] });
  await v.step();
  assert.equal(row(v, '2.1').life.file, 'dev');
});

test('a secret the suite prints never reaches the failed attempt', async () => {
  const w = world();
  w.config.during = null;
  const shell = async () => ({ code: 1, output: `boom ${SECRETS.__SK__}` });
  const merger = createMerger({ clock: w.clock, state: w.state, project: 'atlas', folder: w.folder, review: async () => ({ findings: [] }), shell, nextRun: ({ attempts }) => ({ kind: 'merge', attempt: attempts.at(-1).id }), specOf: () => ({}), read: async () => ({ work: WORK, items: w.items, project: {} }) });
  w.finish('2.1', { 'a.txt': 'a\n' });
  await merger.step(w.clock.now());
  await merger.idle();
  await merger.step(w.clock.now());
  assert.doesNotMatch(JSON.stringify(w.state.get('attempts', 'atlas/billing/2.1/a1')), /4f9a8b7c/);
  assert.equal(readFileSync(join(w.folder, '.git/HEAD'), 'utf8').startsWith('ref:'), true);
});

test('a step never waits for the suite: the merge runs as a job, one at a time, and its result is applied once', async () => {
  const w = world();
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  w.config.during = () => held;
  w.finish('2.1', { 'a.txt': 'a\n' });
  w.finish('2.2', { 'b.txt': 'b\n' });
  await w.merger.step(w.clock.now());
  assert.equal(row(w, '2.1').life.state, 'merging', 'the step returned while the suite runs');
  await w.merger.step(w.clock.now());
  assert.equal(row(w, '2.2'), null, 'one merge at a time');
  release();
  await w.merger.idle();
  assert.equal(w.suites.length, 1);
  assert.equal(row(w, '2.1').life.state, 'merging', 'the job writes nothing: a step applies its result');
  await w.merger.step(w.clock.now());
  assert.equal(row(w, '2.1').life.state, 'merged');
  const tip = w.remoteTip();
  await w.merger.step(w.clock.now());
  await w.merger.idle();
  await w.merger.step(w.clock.now());
  assert.equal(row(w, '2.1').life.commit, tip, 'applied once');
  assert.equal(row(w, '2.2').life.state, 'merged');
});

test('a merger halted in the middle of a suite pushes and writes nothing; the next merger runs that merge again', async () => {
  const w = world();
  const before = w.remoteTip();
  w.config.during = () => new Promise(() => {});
  w.finish('2.1', { 'a.txt': 'a\n' });
  await w.merger.step(w.clock.now());
  await w.merger.halt();
  await w.merger.step(w.clock.now());
  assert.equal(row(w, '2.1').life.state, 'merging');
  assert.equal(w.remoteTip(), before);
  w.config.during = null;
  const again = createMerger({ clock: w.clock, state: w.state, project: 'atlas', folder: w.folder, review: async () => ({ findings: [] }), shell: async () => ({ code: 0, output: 'ok' }), nextRun: () => ({ kind: 'wait' }), specOf: () => ({}), read: async () => ({ work: WORK, items: w.items, project: {} }) });
  await again.step(w.clock.now());
  await again.idle();
  await again.step(w.clock.now());
  assert.equal(row(w, '2.1').life.state, 'merged');
  assert.equal(w.remoteFile('a.txt'), 'a');
});

test('the merge review has an id of its own, never an attempt\'s: m and the number of the attempt it merges', async () => {
  const w = world();
  w.finish('2.1', { 'a.txt': 'a\n' }, { n: 3 });
  await w.step();
  assert.deepEqual(w.reviews.map((r) => r.spec.id), ['atlas/billing/2.1/m3']);
});


test('two attempts that tick adjacent lines of one tasks.md: the second merges with both ticks, and the suite runs on it', async () => {
  const w = world({ files: { [TASKS]: tasksWith([]) } });
  w.finish('2.1', { [TASKS]: tasksWith(['2.1']), 'a.txt': 'a\n' });
  w.finish('2.2', { [TASKS]: tasksWith(['2.2']), 'b.txt': 'b\n' });
  await w.step();
  assert.equal(row(w, '2.1').life.state, 'merged');
  await w.step();
  assert.equal(row(w, '2.2').life.state, 'merged', JSON.stringify(row(w, '2.2').life));
  assert.equal(w.remoteFile(TASKS), tasksWith(['2.1', '2.2']).trim());
  assert.equal(w.remoteFile('b.txt'), 'b');
  assert.equal(w.suites.length, 2);
  assert.equal(gitSync(w.repo.remote, 'log', '-1', '--format=%s', w.remoteTip()), 'Merge atlas/billing/2.2 (atlas/billing/2.2/a1)');
  assert.equal(gitSync(w.folder, 'status', '--porcelain'), '');
});

test('a tasks.md changed beyond a tick is refused before any merge; a conflict in another file beside the ticks stays red', async () => {
  const w = world({ files: { [TASKS]: tasksWith([]) } });
  w.finish('2.1', { [TASKS]: tasksWith(['2.1']) });
  w.finish('2.2', { [TASKS]: tasksWith(['2.2'], { '2.1 Make the table': '2.1 Make the big table' }) });
  await w.step();
  await w.step();
  assert.deepEqual([row(w, '2.2').life.state, row(w, '2.2').life.rule], ['refused', 'tasks-file']);
  assert.equal(w.remoteFile(TASKS), tasksWith(['2.1']).trim(), 'nothing of 2.2 reached the branch');
  assert.equal(gitSync(w.folder, 'status', '--porcelain'), '');

  const v = world({ files: { [TASKS]: tasksWith([]), 'shared.txt': 'one\n' } });
  v.finish('2.1', { [TASKS]: tasksWith(['2.1']), 'shared.txt': 'two\n' });
  v.finish('2.2', { [TASKS]: tasksWith(['2.2']), 'shared.txt': 'three\n' });
  await v.step();
  await v.step();
  assert.equal(row(v, '2.2').life.state, 'red');
  assert.equal(v.remoteFile(TASKS), tasksWith(['2.1']).trim(), 'nothing of 2.2 reached the branch');
});

test('a merge keeps when it started, merged or red, so the record tells the suite and review from the queue before them', async () => {
  const w = world();
  const startedAt = w.clock.now();
  w.config.during = () => w.clock.advance(90_000);
  w.finish('2.1', { 'apps/api/billing.js': 'export const a = 1;\n' });
  await w.step();
  assert.deepEqual([row(w, '2.1').life.state, row(w, '2.1').life.startedAt, row(w, '2.1').life.at], ['merged', startedAt, startedAt + 90_000]);
  w.finish('2.2', { RED: 'x\n' });
  await w.step();
  assert.deepEqual([row(w, '2.2').life.state, row(w, '2.2').life.startedAt, row(w, '2.2').life.at], ['red', startedAt + 90_000, startedAt + 180_000]);
});

test('a merged or red row says when its job ended, not the later step that read it, and keeps when it started', async () => {
  const w = world();
  const startedAt = w.clock.now();
  w.config.during = () => w.clock.advance(90_000);
  w.finish('2.1', { 'apps/api/billing.js': 'export const a = 1;\n' });
  await w.merger.step(w.clock.now());
  await w.merger.idle();
  w.clock.advance(3_000); // the tick that reads the job comes later
  await w.merger.step(w.clock.now());
  assert.deepEqual([row(w, '2.1').life.state, row(w, '2.1').life.startedAt, row(w, '2.1').life.at], ['merged', startedAt, startedAt + 90_000]);
  w.finish('2.2', { RED: 'x\n' });
  const second = w.clock.now();
  await w.merger.step(second);
  await w.merger.idle();
  w.clock.advance(3_000);
  await w.merger.step(w.clock.now());
  assert.deepEqual([row(w, '2.2').life.state, row(w, '2.2').life.startedAt, row(w, '2.2').life.at], ['red', second, second + 90_000]);
  assert.equal(w.state.get('attempts', 'atlas/billing/2.2/a1').life.endedAt, second + 90_000);
});

test('the step that applies a finished merge starts the next one in the same step, and the first result is applied once', async () => {
  const w = world();
  w.finish('2.1', { 'a.txt': 'a\n' });
  w.finish('2.2', { 'b.txt': 'b\n' });
  await w.merger.step(w.clock.now());
  await w.merger.idle();
  w.clock.advance(1_000);
  await w.merger.step(w.clock.now());
  const first = row(w, '2.1');
  assert.equal(first.life.state, 'merged');
  assert.equal(row(w, '2.2').life.state, 'merging', 'no step in between: the merger is never idle while an item is ready');
  assert.equal(row(w, '2.2').life.startedAt, w.clock.now());
  await w.merger.idle();
  await w.merger.step(w.clock.now());
  await w.merger.step(w.clock.now());
  assert.deepEqual(row(w, '2.1'), first, 'applied once');
  assert.equal(row(w, '2.2').life.state, 'merged');
  assert.equal(w.suites.length, 2);
  assert.equal(w.remoteFile('a.txt'), 'a');
  assert.equal(w.remoteFile('b.txt'), 'b');
});

test('a merge job that ends rings its loop, so the step that applies it comes at once', async () => {
  const w = world();
  const ended = [];
  const merger = createMerger({ clock: w.clock, state: w.state, project: 'atlas', folder: w.folder, review: async () => ({ findings: [] }), shell: async () => ({ code: 0, output: 'ok' }),
    nextRun: ({ attempts }) => ({ kind: 'merge', attempt: attempts.at(-1).id }), specOf: ({ item, run }) => ({ id: `${item.id}/a${run.n}`, kind: run.run }),
    read: async () => ({ work: WORK, items: [...w.items], project: {} }), onEnd: (why) => ended.push(why) });
  w.finish('2.1', { 'a.txt': 'a\n' });
  await merger.step(w.clock.now());
  await merger.idle();
  assert.deepEqual(ended, ['merge']);
});

test('the full suite is not run twice on one tree: when the attempt\'s own run of that command passed on the merge\'s tree, the merge says so and skips it', async () => {
  const w = world();
  const said = [];
  const env = { PATH: '/usr/bin:/bin', LANG: 'C' };
  const id = (task) => suiteEnvId(checkEnv(env, { keep: [], remove: [], home: '', tmp: '', attempt: `atlas/billing/${task}/a1` }));
  const merger = createMerger({ clock: w.clock, state: w.state, project: 'atlas', folder: w.folder, env, say: (line) => said.push(line),
    review: async () => ({ findings: [] }), shell: async (command) => { w.suites.push({ command }); return { code: 0, output: 'ok' }; },
    nextRun: ({ attempts }) => ({ kind: 'merge', attempt: attempts.at(-1).id }), specOf: ({ item, run }) => ({ id: `${item.id}/a${run.n}`, kind: run.run }),
    read: async () => ({ work: WORK, items: [...w.items], project: {} }) });
  const step = async () => {
    await merger.step(w.clock.now());
    await merger.idle();
    await merger.step(w.clock.now());
  };
  const testedOn = (task, tested) => {
    const id = `atlas/billing/${task}/a1`;
    const row = w.state.get('attempts', id);
    w.state.put('attempts', { ...row, life: { ...row.life, tested } });
    return gitSync(w.repo.remote, 'rev-parse', `${row.life.head}^{tree}`);
  };

  const head = w.finish('2.1', { 'a.txt': 'a\n' });
  const tree = gitSync(w.repo.remote, 'rev-parse', `${head}^{tree}`);
  testedOn('2.1', [{ command: 'npm test', tree, env: id('2.1') }]);
  await step();
  assert.equal(row(w, '2.1').life.state, 'merged');
  assert.equal(w.suites.length, 0, 'the integration branch had not moved: the merge holds the very tree the attempt tested');
  assert.deepEqual(row(w, '2.1').life.suite, { skipped: 'npm test', tree, by: 'atlas/billing/2.1/a1' });
  assert.match(said.join('\n'), new RegExp(`atlas/billing/2\\.1: the full suite \\(npm test\\) is not run again: the attempt's own run passed on this tree ${tree.slice(0, 12)}`));

  // 2.2 and 2.3 branch from one head: 2.2 merges first, so 2.3's merge holds another tree than the one it tested
  const own = (task) => gitSync(w.repo.remote, 'rev-parse', `${w.finish(task, { [`${task}.txt`]: `${task}\n` })}^{tree}`);
  const trees = { '2.2': own('2.2'), '2.3': own('2.3') };
  testedOn('2.2', [{ command: 'npm run test:db', tree: trees['2.2'], env: id('2.2') }]);
  testedOn('2.3', [{ command: 'npm test', tree: trees['2.3'], env: id('2.3') }]);
  await step();
  await step();
  assert.equal(row(w, '2.2').life.state, 'merged');
  assert.equal(row(w, '2.3').life.state, 'merged');
  assert.equal(w.suites.length, 2, 'another command than the full suite, or another tree: it runs');
  assert.equal(row(w, '2.2').life.suite, undefined);
  assert.equal(row(w, '2.3').life.suite, undefined);
});

test('a suite is skipped only in the very environment the merge gives it, and the remote is read before and after all the same', async () => {
  const w = world();
  const env = { PATH: '/usr/bin:/bin', LANG: 'C', CI: '1' };
  const work = { ...WORK, guard: { ...WORK.guard, mergeEnv: ['CI'] } };
  const id = (over, task = '2.2') => suiteEnvId(checkEnv({ ...env, ...over }, { keep: ['CI'], remove: [], home: '', tmp: '', attempt: `atlas/billing/${task}/a1` }));
  const reviewing = { during: null };
  const merger = createMerger({ clock: w.clock, state: w.state, project: 'atlas', folder: w.folder, env,
    review: async () => { await reviewing.during?.(); return { findings: [] }; }, shell: async (command) => { w.suites.push({ command }); return { code: 0, output: 'ok' }; },
    nextRun: ({ attempts }) => ({ kind: 'merge', attempt: attempts.at(-1).id }), specOf: ({ item, run }) => ({ id: `${item.id}/a${run.n}`, kind: run.run }),
    read: async () => ({ work, items: [...w.items], project: {} }) });
  const step = async () => {
    await merger.step(w.clock.now());
    await merger.idle();
    await merger.step(w.clock.now());
  };
  const testedAs = (task, files, envId) => {
    const head = w.finish(task, files);
    const row = w.state.get('attempts', `atlas/billing/${task}/a1`);
    w.state.put('attempts', { ...row, life: { ...row.life, tested: [{ command: 'npm test', tree: gitSync(w.repo.remote, 'rev-parse', `${head}^{tree}`), env: envId }] } });
  };
  // the machine ran it with CI=2: not the merge's environment
  testedAs('2.1', { 'a.txt': 'a\n' }, id({ CI: '2' }, '2.1'));
  await step();
  assert.equal(row(w, '2.1').life.state, 'merged');
  assert.equal(w.suites.length, 1, 'another environment: the suite runs');
  // the same tree, command and environment: skipped, but a stage branch pushed while the review ran is still seen
  w.repo.git('fetch', '-q', 'origin'); // 2.2 starts from the head 2.1 made, so its merge holds its own tree
  testedAs('2.2', { 'b.txt': 'b\n' }, id({}));
  reviewing.during = async () => {
    reviewing.during = null;
    w.repo.git('push', '-q', 'origin', `${w.remoteTip()}:refs/heads/env/production`);
  };
  await merger.step(w.clock.now());
  await merger.idle();
  await assert.rejects(merger.step(w.clock.now()), /ALARM atlas: the remote's env\/production moved/);
  assert.equal(w.suites.length, 1, 'the suite was skipped');
  assert.deepEqual([row(w, '2.2').life.state, row(w, '2.2').life.rule], ['refused', 'remote-moved']);
});

test('the copy of a merge its suite and review ran in is removed when the merge job ends, green or red', async () => {
  const w = world();
  w.finish('2.1', { 'a.txt': 'a\n' });
  await w.step();
  assert.equal(row(w, '2.1').life.state, 'merged');
  assert.equal(existsSync(checksFolder(w.folder)), false, 'nothing of the merged code is left in the temporary folder');
  w.repo.git('fetch', '-q', 'origin');
  w.finish('2.2', { RED: 'x\n' });
  await w.step();
  assert.equal(row(w, '2.2').life.state, 'red');
  assert.equal(existsSync(checksFolder(w.folder)), false);
});

const recordOf = (command, code, ms, head) => ({ command, code, ms, head, tree: null, tail: 'ok' });

test('5.1: a merge row keeps the evidence of its full suite: the command, its code, its time, the merge commit and its tree; red too', async () => {
  const w = world();
  w.finish('2.1', { 'apps/api/billing.js': 'export const a = 1;\n' });
  w.config.during = () => w.clock.advance(41_000);
  await w.step();
  const merged = row(w, '2.1');
  assert.deepEqual(merged.life.evidence, [{ command: 'npm test', code: 0, ms: 41_000, head: merged.life.commit, tree: gitSync(w.repo.remote, 'rev-parse', `${merged.life.commit}^{tree}`), tail: 'suite: ok' }]);
  w.config.during = null;
  w.finish('2.2', { RED: 'x\n' });
  await w.step();
  const red = row(w, '2.2');
  assert.equal(red.life.state, 'red');
  assert.deepEqual(red.life.evidence.map((e) => [e.command, e.code, e.tail]), [['npm test', 1, 'suite: 1 failing']]);
});

test('5.2: the merge commit carries one Tested: trailer per record of the attempt and of its suite, and git log shows them', async () => {
  const w = world();
  const head = w.finish('2.1', { 'apps/api/billing.js': 'export const a = 1;\n' });
  const attempt = w.state.get('attempts', 'atlas/billing/2.1/a1');
  w.state.put('attempts', { ...attempt, life: { ...attempt.life, evidence: [recordOf('npm test -w db', 0, 41_000, head), recordOf('npm run e2e', 0, 2_500, head)] } });
  w.config.during = () => w.clock.advance(192_000);
  await w.step();
  const merged = row(w, '2.1');
  assert.equal(w.remoteTip(), merged.life.commit);
  const message = gitSync(w.repo.remote, 'log', '-1', '--format=%B', merged.life.commit);
  assert.equal(message, 'Merge atlas/billing/2.1 (atlas/billing/2.1/a1)\n\nTested: npm test -w db, exit 0, 41s\nTested: npm run e2e, exit 0, 3s\nTested: npm test, exit 0, 3m12s');
  assert.equal(gitSync(w.repo.remote, 'log', '-1', '--format=%(trailers:key=Tested,valueonly,separator=%x7c)', merged.life.commit), 'npm test -w db, exit 0, 41s|npm run e2e, exit 0, 3s|npm test, exit 0, 3m12s', 'git reads them as trailers');
  assert.equal(gitSync(w.repo.remote, 'rev-list', '--parents', '-n', '1', merged.life.commit).split(' ')[2], head, 'still the merge of the attempt\'s head');
  assert.deepEqual(merged.life.evidence.map((e) => [e.command, e.head]), [['npm test -w db', head], ['npm run e2e', head], ['npm test', merged.life.commit]]);
});

// ---------------------------------------------------------------- merge.batch

const firstParents = (w) => gitSync(w.repo.remote, 'log', '--first-parent', '--format=%H %s', w.remoteTip()).split('\n').map((line) => [line.slice(0, 40), line.slice(41)]);
const secondParent = (w, commit) => gitSync(w.repo.remote, 'rev-list', '--parents', '-n', '1', commit).split(' ')[2];
const message = (w, commit) => gitSync(w.repo.remote, 'log', '-1', '--format=%B', commit);

test('batch 2: two finished items merge under one suite, each its own merge commit, each row merged with its own', async () => {
  const w = world({ batch: 2 });
  const one = w.finish('2.1', { 'a.txt': 'a\n' });
  const two = w.finish('2.2', { 'b.txt': 'b\n' });
  const base = w.remoteTip();
  await w.step();
  const [first, second] = [row(w, '2.1'), row(w, '2.2')];
  assert.deepEqual([first.life.state, second.life.state], ['merged', 'merged']);
  assert.equal(w.suites.length, 1, 'one suite for the two');
  assert.deepEqual(w.reviews.map((r) => r.spec.id).sort(), ['atlas/billing/2.1/m1', 'atlas/billing/2.2/m1'], 'a review of each, with its own id');
  assert.equal(new Set(w.reviews.map((r) => r.cwd)).size, 1, 'on one tree');
  assert.equal(w.remoteTip(), second.life.commit, 'the top commit is the second item\'s');
  assert.notEqual(first.life.commit, second.life.commit);
  assert.equal(second.life.at - first.life.at, 1, 'the release orders merges by their time: the lower one is a millisecond before the top one');
  assert.equal(second.life.startedAt, first.life.startedAt);
  const history = firstParents(w);
  assert.deepEqual(history.slice(0, 3).map(([commit]) => commit), [second.life.commit, first.life.commit, base]);
  assert.deepEqual(history.slice(0, 2).map(([, subject]) => subject), ['Merge atlas/billing/2.2 (atlas/billing/2.2/a1)', 'Merge atlas/billing/2.1 (atlas/billing/2.1/a1)']);
  assert.equal(secondParent(w, first.life.commit), one);
  assert.equal(secondParent(w, second.life.commit), two);
  assert.equal(w.remoteFile('a.txt'), 'a');
  assert.equal(w.remoteFile('b.txt'), 'b');
  assert.equal(w.remoteFile(TASKS), tasksWith(['2.1', '2.2']).trim(), 'the two ticks of one task list are both there');
  assert.equal(gitSync(w.folder, 'status', '--porcelain'), '');
});

test('batch 2: each commit carries its own attempt\'s evidence, the suite\'s is on the top one, and the tested tree is the tree pushed', async () => {
  const w = world({ batch: 2 });
  const one = w.finish('2.1', { 'a.txt': 'a\n' });
  const two = w.finish('2.2', { 'b.txt': 'b\n' });
  for (const [task, head, command] of [['2.1', one, 'npm test -w db'], ['2.2', two, 'npm run e2e']]) {
    const attempt = w.state.get('attempts', `atlas/billing/${task}/a1`);
    w.state.put('attempts', { ...attempt, life: { ...attempt.life, evidence: [recordOf(command, 0, 1_000, head)] } });
  }
  w.config.during = () => w.clock.advance(5_000);
  await w.step();
  const [first, second] = [row(w, '2.1'), row(w, '2.2')];
  assert.equal(message(w, first.life.commit), 'Merge atlas/billing/2.1 (atlas/billing/2.1/a1)\n\nTested: npm test -w db, exit 0, 1s');
  assert.equal(message(w, second.life.commit), 'Merge atlas/billing/2.2 (atlas/billing/2.2/a1)\n\nTested: npm run e2e, exit 0, 1s\nTested: npm test, exit 0, 5s');
  assert.deepEqual(first.life.evidence.map((e) => [e.command, e.head]), [['npm test -w db', one]]);
  assert.deepEqual(second.life.evidence.map((e) => [e.command, e.head]), [['npm run e2e', two], ['npm test', second.life.commit]]);
  assert.equal(second.life.evidence.at(-1).tree, gitSync(w.repo.remote, 'rev-parse', `${second.life.commit}^{tree}`), 'the suite ran on the tree that was pushed');
  assert.equal(secondParent(w, second.life.commit), two);
  assert.equal(gitSync(w.repo.remote, 'rev-parse', `${second.life.commit}^`), first.life.commit, 'the chain is the rewritten one');
});

test('batch 3: a later member that does not merge beside the others is left out without a failure; its own turn is a conflict as ever, and its fix merges', async () => {
  const w = world({ batch: 3 });
  w.finish('2.1', { 'a.txt': 'a\n' });
  w.finish('2.2', { d: 'a file\n' });
  w.finish('2.3', { 'd/x.txt': 'in a folder\n' }); // no file in common with 2.2, and still a clash
  await w.step();
  assert.deepEqual([row(w, '2.1').life.state, row(w, '2.2').life.state], ['merged', 'merged']);
  assert.equal(w.suites.length, 1);
  assert.equal(w.reviews.length, 2, 'it was not reviewed in the batch');
  assert.equal(gitSync(w.folder, 'status', '--porcelain'), '');
  assert.equal(row(w, '2.3').life.state, 'merging', 'put back in the queue, and picked again in the step that applied the batch');
  assert.equal(w.state.get('attempts', 'atlas/billing/2.3/a1').life.state, 'done', 'not failed');
  const onto = w.remoteTip();
  await w.step(); // alone, first: the conflict of any merge
  assert.equal(row(w, '2.3').life.state, 'red');
  assert.equal(w.state.get('attempts', 'atlas/billing/2.3/a1').life.reason.kind, 'conflict');
  assert.equal(w.remoteTip(), onto);
  // its fix, from the new head: merged
  w.finish('2.3', { 'folder/x.txt': 'in a folder\n' }, { n: 3 });
  await w.step();
  assert.equal(w.state.get('merges', 'atlas/billing/2.3/a3').life.state, 'merged');
  assert.equal(w.remoteFile('folder/x.txt'), 'in a folder');
});

test('batch 2: a first member that does not merge is a conflict as ever, and the other is not taken down with it', async () => {
  const w = world({ batch: 2, files: { 'shared.txt': 'one\n' } });
  w.finish('2.1', { 'shared.txt': 'two\n' });
  w.finish('2.2', { 'b.txt': 'b\n' });
  const { repo } = w;
  repo.write({ 'shared.txt': 'moved\n' }); // the integration head moves under 2.1
  repo.commit('the integration moves');
  repo.git('push', '-q', 'origin', repo.integration);
  await w.step();
  assert.equal(row(w, '2.1').life.state, 'red');
  assert.equal(w.state.get('attempts', 'atlas/billing/2.1/a1').life.reason.kind, 'conflict');
  assert.equal(w.state.get('attempts', 'atlas/billing/2.2/a1').life.state, 'done');
  assert.equal(row(w, '2.2').life.state, 'merging', 'picked again at once, alone');
  await w.step();
  assert.equal(row(w, '2.2').life.state, 'merged');
  assert.equal(w.remoteFile('b.txt'), 'b');
});

test('batch 2: a red suite fails no one, and the merges go one at a time until one is green, so the culprit gets its own red', async () => {
  const four = tasksMd([['2. Store', ...['2.1 Make the table', '2.2 Fill the table', '2.3 Index it', '2.4 Drop the old one'].map((title) => [title, false])]]);
  const w = world({ batch: 2, files: { [TASKS]: four } });
  const before = w.remoteTip();
  w.finish('2.1', { 'a.txt': 'a\n' });
  w.finish('2.2', { RED: 'x\n' });
  await w.merger.step(w.clock.now());
  await w.merger.idle();
  await w.merger.step(w.clock.now()); // the red batch is applied, the next merge starts, alone
  for (const task of ['2.1', '2.2']) assert.equal(w.state.get('attempts', `atlas/billing/${task}/a1`).life.state, 'done', `${task} is not failed`);
  assert.deepEqual([row(w, '2.1').life.state, row(w, '2.2')], ['merging', null], 'only 2.1 was taken up again');
  assert.equal(w.remoteTip(), before, 'the batch pushed nothing');
  await w.step(); // 2.1 green, merged alone; 2.2 starts alone
  await w.step(); // 2.2 alone: its own red
  assert.equal(row(w, '2.1').life.state, 'merged');
  assert.equal(w.remoteFile('a.txt'), 'a');
  assert.deepEqual(w.reviews.map((r) => r.spec.id), ['atlas/billing/2.1/m1'], 'the red suites were not reviewed');
  const red = row(w, '2.2');
  assert.equal(red.life.state, 'red');
  assert.match(red.life.output, /suite: 1 failing/);
  const failed = w.state.get('attempts', 'atlas/billing/2.2/a1');
  assert.deepEqual([failed.life.state, failed.life.reason.kind], ['failed', 'red-merge']);
  assert.equal(w.suites.length, 3);
  // one green, and the batches are back
  w.finish('2.3', { 'c.txt': 'c\n' });
  w.finish('2.4', { 'd.txt': 'd\n' });
  await w.step();
  assert.deepEqual([row(w, '2.3').life.state, row(w, '2.4').life.state], ['merged', 'merged']);
  assert.equal(w.suites.length, 4, 'two items, one suite');
});

test('batch 2: findings of the merge review fail no one either, and the same items then merge alone', async () => {
  const w = world({ batch: 2 });
  const before = w.remoteTip();
  w.config.findings = ['the table is dropped without a way back'];
  w.finish('2.1', { 'a.txt': 'a\n' });
  w.finish('2.2', { 'b.txt': 'b\n' });
  await w.merger.step(w.clock.now());
  await w.merger.idle();
  assert.equal(w.reviews.length, 2, 'both were reviewed, together');
  w.config.findings = [];
  await w.merger.step(w.clock.now()); // the red batch is applied: no row, nothing failed, alone from here
  assert.equal(w.remoteTip(), before);
  for (const task of ['2.1', '2.2']) assert.equal(w.state.get('attempts', `atlas/billing/${task}/a1`).life.state, 'done');
  assert.deepEqual([row(w, '2.1').life.state, row(w, '2.2')], ['merging', null]);
  await w.step();
  await w.step();
  assert.deepEqual([row(w, '2.1').life.state, row(w, '2.2').life.state], ['merged', 'merged']);
  assert.equal(w.suites.length, 3, 'the batch, then one each');
  assert.equal(firstParents(w).slice(0, 2).length, 2);
});

test('batch 1, written or not, is the merger as it was: one item per merge, a suite and a review each', async () => {
  for (const batch of [undefined, 1]) {
    const w = world({ batch });
    w.finish('2.1', { 'a.txt': 'a\n' });
    w.finish('2.2', { 'b.txt': 'b\n' });
    await w.merger.step(w.clock.now());
    assert.deepEqual([row(w, '2.1').life.state, row(w, '2.2')], ['merging', null], `batch ${batch}: the second waits`);
    await w.merger.idle();
    await w.merger.step(w.clock.now());
    assert.equal(row(w, '2.1').life.state, 'merged');
    assert.equal(row(w, '2.2').life.state, 'merging');
    await w.step();
    assert.equal(w.suites.length, 2);
    assert.equal(w.reviews.length, 2);
    assert.equal(row(w, '2.2').life.commit, w.remoteTip());
    assert.equal(gitSync(w.repo.remote, 'rev-parse', `${w.remoteTip()}^`), row(w, '2.1').life.commit);
  }
});

test('batch 2: after a crash with several merging rows, the remote has them: each is recorded merged with its own commit; it does not: the rows go and the items are picked again', async () => {
  const w = world({ batch: 2 });
  w.finish('2.1', { 'a.txt': 'a\n' });
  w.finish('2.2', { 'b.txt': 'b\n' });
  await w.step();
  const done = ['2.1', '2.2'].map((task) => row(w, task));
  const tip = w.remoteTip();
  for (const merged of done) w.state.put('merges', { project: 'atlas', item: merged.item, attempt: merged.attempt, life: { state: 'merging', startedAt: 5 } });
  await w.merger.step(w.clock.now());
  assert.deepEqual(['2.1', '2.2'].map((task) => row(w, task).life.commit), done.map((merged) => merged.life.commit), 'each its own commit');
  assert.equal(w.remoteTip(), tip);
  assert.equal(w.suites.length, 1);

  const lost = world({ batch: 2 });
  lost.finish('2.1', { 'a.txt': 'a\n' });
  lost.finish('2.2', { 'b.txt': 'b\n' });
  for (const task of ['2.1', '2.2']) lost.state.put('merges', { project: 'atlas', item: `atlas/billing/${task}`, attempt: `atlas/billing/${task}/a1`, life: { state: 'merging', startedAt: 5 } });
  await lost.merger.step(lost.clock.now());
  assert.deepEqual([row(lost, '2.1'), row(lost, '2.2')], [null, null]);
  assert.equal(lost.suites.length, 0);
  await lost.step();
  assert.deepEqual([row(lost, '2.1').life.state, row(lost, '2.2').life.state], ['merged', 'merged']);
  assert.equal(lost.suites.length, 1);
});

test('batch 2: a guarded head that moved while the batch ran refuses every member and pauses the project', async () => {
  const w = world({ batch: 2 });
  w.finish('2.1', { 'a.txt': 'a\n' });
  w.finish('2.2', { 'b.txt': 'b\n' });
  w.config.during = async () => {
    w.config.during = null;
    w.repo.git('checkout', '-q', w.repo.integration);
    w.repo.git('pull', '-q', 'origin', w.repo.integration);
    w.repo.write({ 'other.txt': 'o\n' });
    w.repo.commit('someone else');
    w.repo.git('push', '-q', 'origin', w.repo.integration);
  };
  await w.merger.step(w.clock.now());
  await w.merger.idle();
  await assert.rejects(w.merger.step(w.clock.now()), /ALARM atlas: the remote's integ\/main moved/);
  for (const task of ['2.1', '2.2']) {
    assert.deepEqual([row(w, task).life.state, row(w, task).life.rule], ['refused', 'remote-moved'], task);
    assert.equal(w.state.get('attempts', `atlas/billing/${task}/a1`).life.state, 'failed', task);
  }
  assert.equal(w.state.get('meta', 'paused:atlas').by, 'merger');
});
