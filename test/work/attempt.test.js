// The attempt runner on a machine (part C, src/work/attempt.js), with the scripted agent on a real
// repository. The contract (test/work/contracts/runner.test.js) holds the seam; these hold the rest.
import test from 'node:test';
import { spawn, spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { agentArgs, createRunner, suiteEnvId } from '../../src/work/attempt.js';
import { checkEnv, foundOf, instructions } from '../../src/work/core/attempts.js';
import { pace } from '../../src/work/core/usage.js';
import { clock } from '../../src/work/clock.js';
import { ORDERS } from './fakes/messages.js';
import { fakeRepo, gitSync, tasksMd } from './fakes/repo.js';

const AGENT = join(import.meta.dirname, 'fakes/agent.mjs');
const temp = (name) => mkdtempSync(join(tmpdir(), `runline-${name}-`));

/** A runner on a fresh machine folder whose scripted agent does `plan`. */
const runnerFor = (plan, more = {}) => {
  const folder = more.folder ?? temp('machine');
  return { folder, runner: createRunner({ clock, folder, env: { PATH: process.env.PATH, FAKE_AGENT: JSON.stringify(plan), ...more.env } }) };
};

/** A spec on a fresh repository whose change billing has 2.2 open. */
function specOn(repo, more = {}) {
  repo.write({ 'openspec/changes/billing/tasks.md': tasksMd([['2. Store', ['2.1 Make the table', true], ['2.2 Fill the table', false]]]) });
  const from = repo.commit('billing: tasks', repo.integration);
  repo.git('push', '-q', 'origin', repo.integration);
  return { ...ORDERS.run[0], repo: repo.remote, from, command: `node ${AGENT}`, tests: { full: 'true', folders: {} }, timeLimitMs: 60_000, base: null, findings: [], ...more };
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

const logOf = (runner, id) => runner.logs().filter((c) => c.attempt === id).map((c) => c.text).join('');

test('the agent command: the real agent by default, a project command split on spaces with its placeholders', () => {
  const file = '/m/.runline/attempts/x/instructions.md';
  const v1 = (command) => ({ command });
  assert.deepEqual(agentArgs(v1(null), { file, text: 'do 2.2' }), ['claude', '-p', 'do 2.2', '--output-format', 'stream-json', '--verbose']);
  assert.deepEqual(agentArgs(v1('node agent.mjs --task {file}'), { file, text: 't' }), ['node', 'agent.mjs', '--task', file]);
  assert.deepEqual(agentArgs(v1('  my-agent   --prompt={text} '), { file, text: 'a {file} b' }), ['my-agent', '--prompt=a {file} b']);
  assert.deepEqual(agentArgs(v1('node agent.mjs'), { file, text: 't' }), ['node', 'agent.mjs', file]);
});

test('2.2: a v2 order runs its agent\'s argv only, {file} and {text} filled, never its command', () => {
  const file = '/m/.runline/attempts/x/instructions.md';
  const agent = (argv) => ({ name: 'quick', runner: 'codex', model: 'gpt-5-codex', effort: 'low', argv });
  assert.deepEqual(agentArgs({ command: 'node other.mjs', agent: agent(['codex', 'exec', '--json', '-c', 'model_reasoning_effort=low', '{text}']) }, { file, text: 'do 2.1' }),
    ['codex', 'exec', '--json', '-c', 'model_reasoning_effort=low', 'do 2.1']);
  assert.deepEqual(agentArgs({ command: null, agent: agent(['node', 'agent.mjs']) }, { file, text: 't' }), ['node', 'agent.mjs', file], 'neither placeholder: the file last, as for a command');
});

test('2.2: the machine runs the argv of the order, not the command beside it', async () => {
  const seen = join(temp('seen'), 'seen.json');
  const { runner } = runnerFor({ report: seen, commit: true, tick: true });
  const spec = specOn(fakeRepo(), { command: 'no-such-agent {file}', agent: { name: 'careful', runner: 'claude', model: 'opus', effort: 'high', argv: ['node', AGENT, '--model', 'opus', '{file}'] } });
  runner.start(spec);
  const got = await ended(runner, spec.id);
  assert.equal(got.state, 'done', JSON.stringify(got));
  const { env, args } = JSON.parse(readFileSync(seen, 'utf8'));
  assert.deepEqual(args, ['--model', 'opus', env.RUNLINE_INSTRUCTIONS]);
});

test('the agent works in its own checkout of the commit, and its instructions file stays out of the commit', async () => {
  const seen = join(temp('seen'), 'seen.json');
  const { runner, folder } = runnerFor({ report: seen, commit: true, tick: true });
  const repo = fakeRepo();
  const spec = specOn(repo);
  runner.start(spec);
  const got = await ended(runner, spec.id);
  assert.equal(got.state, 'done', JSON.stringify(got));
  const { env, args } = JSON.parse(readFileSync(seen, 'utf8'));
  assert.ok(env.RUNLINE_INSTRUCTIONS.startsWith(folder));
  assert.equal(args.at(-1), env.RUNLINE_INSTRUCTIONS);
  assert.match(readFileSync(env.RUNLINE_INSTRUCTIONS, 'utf8'), /^project: atlas\nchange: billing\ntask: 2\.2\n/);
  repo.git('fetch', '-q', 'origin');
  const files = repo.git('diff', '--name-only', spec.from, `origin/${spec.branch}`).split('\n');
  assert.deepEqual(files.sort(), ['openspec/changes/billing/tasks.md', 'packages/db/task-2.2.txt']);
  assert.equal(repo.git('rev-parse', `origin/${spec.branch}^`), spec.from);
});

test('what the agent prints is the log, each line redacted before it leaves the machine', async () => {
  const secret = 'sk-live-' + 'a1B2c3D4e5F6g7H8i9J0k1L2';
  const { runner } = runnerFor({ stream: ['started', `the key is ${secret}`, { type: 'result', result: 'ok' }], commit: true, tick: true });
  const spec = specOn(fakeRepo());
  runner.start(spec);
  await ended(runner, spec.id);
  const log = logOf(runner, spec.id);
  assert.match(log, /^started\n/);
  assert.match(log, /\[hidden\]/);
  assert.ok(!log.includes(secret));
  assert.ok(runner.logs().every((c) => c.text.length <= 64 * 1024));
});

test('acked logs, usage and results are forgotten; a log is resent from where the ack stopped', async () => {
  const { runner } = runnerFor({ stream: ['one', 'two'], commit: true, tick: true });
  const spec = specOn(fakeRepo());
  runner.start(spec);
  await ended(runner, spec.id);
  const whole = logOf(runner, spec.id);
  runner.forget({ attempts: [], usage: 0, logs: [{ attempt: spec.id, upTo: 4 }] });
  const [rest] = runner.logs();
  assert.deepEqual([rest.offset, rest.text], [4, whole.slice(4)]);
  runner.forget({ attempts: [spec.id], usage: Number.MAX_SAFE_INTEGER, logs: [{ attempt: spec.id, upTo: whole.length }] });
  assert.deepEqual([runner.report(), runner.usage(), runner.logs()], [[], [], []]);
});

test('a runner started again on the same folder never runs an attempt twice, and resends what was not acked', async () => {
  const { runner, folder } = runnerFor({ commit: true, tick: true });
  const spec = specOn(fakeRepo());
  runner.start(spec);
  const got = await ended(runner, spec.id);
  const again = createRunner({ clock, folder, env: { PATH: process.env.PATH } });
  assert.deepEqual(again.report(), [got]);
  again.start(spec);
  assert.deepEqual(again.running(), []);
  again.forget({ attempts: [spec.id], usage: 0, logs: [] });
  assert.deepEqual(createRunner({ clock, folder, env: {} }).report(), []);
});

test('an id ordered again after its result was acked is not run again: it is reported requeued, lost', async () => {
  const { runner, folder } = runnerFor({ commit: true, tick: true });
  const spec = specOn(fakeRepo());
  runner.start(spec);
  await ended(runner, spec.id);
  runner.forget({ attempts: [spec.id], usage: 0, logs: [] });
  // a coordinator that lost its state orders the same id again: it learns at once that it will not run
  runner.start({ ...spec, kind: 'work' });
  assert.deepEqual(runner.running(), []);
  assert.deepEqual(runner.report().map((r) => [r.id, r.state, r.why]), [[spec.id, 'requeued', 'lost']]);
  assert.deepEqual(createRunner({ clock, folder, env: {} }).report().map((r) => r.state), ['requeued'], 'kept on disk until acked');
});

test('an attempt the machine was running when it died is reported requeued, lost, and not run again', async () => {
  const folder = temp('machine');
  const id = 'atlas/billing/2.2/a1';
  mkdirSync(join(folder, '.runline/attempts/atlas_billing_2.2_a1'), { recursive: true });
  writeFileSync(join(folder, '.runline/attempts/atlas_billing_2.2_a1/state.json'), JSON.stringify({ id, report: { id, state: 'running', startedAt: 5, head: null }, forgotten: false }));
  const runner = createRunner({ clock, folder, env: {} });
  const [got] = runner.report();
  assert.deepEqual([got.id, got.state, got.why], [id, 'requeued', 'lost']);
  runner.start(specOn(fakeRepo()));
  assert.deepEqual(runner.running(), []);
});

test('an attempt whose folder was made but whose state was not written when the machine died is reported requeued, lost, and never run', async () => {
  const { folder } = runnerFor({});
  const spec = specOn(fakeRepo());
  mkdirSync(join(folder, '.runline', 'attempts', spec.id.replaceAll('/', '_')), { recursive: true });
  const { runner } = runnerFor({ commit: true, tick: true }, { folder });
  runner.start(spec);
  assert.deepEqual(runner.report().map((r) => [r.id, r.state, r.why]), [[spec.id, 'requeued', 'lost']]);
  assert.deepEqual(runner.running(), []);
});

test('the worktree of an attempt cut short by a crash is removed when the runner starts again', async () => {
  const repo = fakeRepo();
  const spec = specOn(repo);
  const { runner, folder } = runnerFor({ sleepMs: 20_000 });
  runner.start(spec);
  const tree = join(folder, '.runline/attempts/atlas_billing_2.2_a1/tree');
  for (let i = 0; i < 100 && !existsSync(join(tree, 'README.md')); i += 1) await new Promise((resolve) => setTimeout(resolve, 50));
  const state = join(folder, '.runline/attempts/atlas_billing_2.2_a1/state.json');
  const kept = readFileSync(state, 'utf8');
  runner.stop(spec.id, 'drain');
  await ended(runner, spec.id);
  repo.git('-C', join(folder, 'atlas'), 'worktree', 'add', '-q', '--detach', tree, spec.from);
  writeFileSync(state, kept);
  const again = createRunner({ clock, folder, env: {} });
  assert.equal(again.report()[0].why, 'lost');
  for (let i = 0; i < 100 && existsSync(tree); i += 1) await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(existsSync(tree), false);
});

test('an attempt whose repository cannot be cloned fails and says why in its log', async () => {
  const { runner } = runnerFor({});
  const spec = specOn(fakeRepo(), { repo: join(temp('nothing'), 'missing.git') });
  runner.start(spec);
  const got = await ended(runner, spec.id);
  assert.equal(got.state, 'failed');
  assert.match(logOf(runner, spec.id), /clone/);
});

test('the agent of the default command is found on the path, and goes through the same runner', async () => {
  const bin = temp('bin');
  writeFileSync(join(bin, 'claude'), `#!/bin/sh\nexec node ${AGENT} "$@"\n`);
  chmodSync(join(bin, 'claude'), 0o755);
  const seen = join(temp('seen'), 'seen.json');
  const { runner } = runnerFor({ report: seen, commit: true, tick: true }, { env: { PATH: `${bin}:${process.env.PATH}` } });
  const spec = specOn(fakeRepo(), { command: null });
  runner.start(spec);
  const got = await ended(runner, spec.id);
  assert.equal(got.state, 'done', JSON.stringify(got));
  const { args } = JSON.parse(readFileSync(seen, 'utf8'));
  assert.deepEqual([args[0], args.slice(2)], ['-p', ['--output-format', 'stream-json', '--verbose']]);
  assert.match(args[1], /^project: atlas\n/);
  assert.ok(existsSync(bin));
});

test('the runner runs the tests of the owned folders itself: red tests fail the attempt with their output', async () => {
  const { runner } = runnerFor({ commit: true, tick: true });
  const spec = specOn(fakeRepo(), { tests: { full: 'true', folders: { 'packages/db': `node -e 'process.stdout.write("db-suite-red");process.exit(1)'` } } });
  runner.start(spec);
  const got = await ended(runner, spec.id);
  assert.deepEqual([got.state, got.reason?.kind], ['failed', 'tests-red']);
  assert.match(got.reason.output, /db-suite-red/);
});

test('a test command is read by the shell, as the merger and the stages read theirs', async () => {
  const { runner } = runnerFor({ commit: true, tick: true });
  const spec = specOn(fakeRepo(), { tests: { full: 'false || test -n "$RUNLINE_ATTEMPT"', folders: {} } });
  runner.start(spec);
  const got = await ended(runner, spec.id);
  assert.deepEqual([got.state, got.reason?.kind], ['done', undefined]);
});

test('a ticked task whose tests could not run is a failure, tests-not-run', async () => {
  const { runner } = runnerFor({ commit: true, tick: true });
  const spec = specOn(fakeRepo(), { tests: { full: 'runline-no-such-test-program', folders: {} } });
  runner.start(spec);
  const got = await ended(runner, spec.id);
  assert.deepEqual([got.state, got.reason?.kind], ['failed', 'tests-not-run']);
});

test('a change to a protected file fails the checks, and the tests ran in the attempt with the removed names gone', async () => {
  const seen = join(temp('seen'), 'tests.json');
  const { runner } = runnerFor({ commit: true, tick: true }, { env: { PAYMENT_KEY: 'x' } });
  const probe = `node -e 'require("fs").writeFileSync(${JSON.stringify(seen)},JSON.stringify(process.env))'`;
  const spec = specOn(fakeRepo(), { folders: ['.runline'], protect: ['.runline/'], removeEnv: ['PAYMENT_*'], tests: { full: probe, folders: {} } });
  runner.start(spec);
  const got = await ended(runner, spec.id);
  assert.deepEqual([got.state, got.reason?.kind], ['failed', 'checks-red']);
  assert.match(got.reason.output, /\.runline\/task-2\.2\.txt/);
  const testEnv = JSON.parse(readFileSync(seen, 'utf8'));
  assert.equal(testEnv.PAYMENT_KEY, undefined);
  assert.equal(testEnv.RUNLINE_ATTEMPT, spec.id);
});

test('a protected file renamed away fails the checks under its old name', async () => {
  const script = join(temp('agent'), 'move.sh');
  writeFileSync(script, [
    'git mv .runline/work.yaml notes.yaml',
    "sed 's/- \\[ \\] 2.2 /- [x] 2.2 /' openspec/changes/billing/tasks.md > t && mv t openspec/changes/billing/tasks.md",
    'git add -A && git -c user.name=agent -c user.email=agent@atlas.example -c commit.gpgsign=false commit -qm move',
    '',
  ].join('\n'));
  const { runner } = runnerFor({});
  const spec = specOn(fakeRepo({ files: { '.runline/work.yaml': 'version: 1\n' } }), { command: `sh ${script}`, protect: ['.runline/'] });
  runner.start(spec);
  const got = await ended(runner, spec.id);
  assert.deepEqual([got.state, got.reason?.kind], ['failed', 'checks-red']);
  assert.match(got.reason.output, /\.runline\/work\.yaml/);
});

test('an attempt that changes a tasks.md beyond its own tick fails the checks, as the merger would refuse it', async () => {
  const script = join(temp('agent'), 'more.sh');
  writeFileSync(script, [
    "sed 's/- \\[ \\] 2.2 /- [x] 2.2 /' openspec/changes/billing/tasks.md > t && mv t openspec/changes/billing/tasks.md",
    "echo '- [ ] 2.3 A task the agent added' >> openspec/changes/billing/tasks.md",
    'echo x > work.txt && git add -A && git -c user.name=agent -c user.email=agent@atlas.example -c commit.gpgsign=false commit -qm more',
    '',
  ].join('\n'));
  const { runner } = runnerFor({});
  const spec = specOn(fakeRepo(), { command: `sh ${script}` });
  runner.start(spec);
  const got = await ended(runner, spec.id);
  assert.deepEqual([got.state, got.reason?.kind], ['failed', 'checks-red']);
  assert.match(got.reason.output, /openspec\/changes\/billing\/tasks\.md/);
});

test('a review runs on the head it was given, pushes nothing, and reports its findings', async () => {
  const repo = fakeRepo();
  const work = specOn(repo);
  const { runner } = runnerFor({ commit: true, tick: true });
  runner.start(work);
  const { head } = await ended(runner, work.id);
  const review = { ...work, id: 'atlas/billing/2.2/a2', kind: 'review', branch: null, from: head, base: work.from };
  const { runner: reviewer } = runnerFor({ stream: [{ type: 'result', result: 'finding: the table has no index' }] });
  reviewer.start(review);
  const got = await ended(reviewer, review.id);
  assert.deepEqual([got.state, got.findings], ['reviewed', ['the table has no index']]);
  assert.deepEqual(repo.git('ls-remote', repo.remote, 'refs/heads/run/*').split('\n').map((l) => l.split('\t')[1]), [`refs/heads/${work.branch}`]);
  const { runner: clean } = runnerFor({ stream: ['review: clean'] });
  clean.start({ ...review, id: 'atlas/billing/2.2/a4' });
  assert.deepEqual(await ended(clean, 'atlas/billing/2.2/a4').then((r) => [r.state, r.findings]), ['reviewed', []]);
});

test('a fix starts from the reviewed head on its own branch and is told the findings', async () => {
  const repo = fakeRepo();
  const work = specOn(repo);
  const { runner } = runnerFor({ commit: true, tick: true });
  runner.start(work);
  const { head } = await ended(runner, work.id);
  const seen = join(temp('seen'), 'seen.json');
  const fix = { ...work, id: 'atlas/billing/2.2/a3', kind: 'fix', branch: 'run/billing/2.2/a3', from: head, base: work.from, folders: ['packages/fix'], findings: ['the table has no index'] };
  const { runner: fixer } = runnerFor({ report: seen, commit: true });
  fixer.start(fix);
  const got = await ended(fixer, fix.id);
  assert.equal(got.state, 'done', JSON.stringify(got));
  repo.git('fetch', '-q', 'origin');
  assert.equal(repo.git('rev-parse', `origin/${fix.branch}`), got.head);
  assert.equal(repo.git('rev-parse', `${got.head}^`), head);
  assert.match(readFileSync(JSON.parse(readFileSync(seen, 'utf8')).env.RUNLINE_INSTRUCTIONS, 'utf8'), /- the table has no index/);
});

test('a failed attempt keeps its branch on the remote and its log on the machine', async () => {
  const { runner, folder } = runnerFor({ stream: ['working on 2.2'], commit: true, tick: false });
  const repo = fakeRepo();
  const spec = specOn(repo);
  runner.start(spec);
  const got = await ended(runner, spec.id);
  assert.deepEqual([got.state, got.reason?.kind], ['failed', 'not-ticked']);
  assert.notEqual(repo.git('ls-remote', repo.remote, spec.branch), '');
  const dir = join(folder, '.runline/attempts/atlas_billing_2.2_a1');
  assert.match(readFileSync(join(dir, 'log'), 'utf8'), /working on 2\.2/);
  assert.equal(existsSync(join(dir, 'tree')), false);
});

test('what the stream says of usage is kept per attempt, stamped with the declared account when it names none', async () => {
  const stream = [{ type: 'system', subtype: 'init' }, { type: 'result', total_cost_usd: 0.25, usage: { input_tokens: 1, output_tokens: 2, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } }];
  const { runner } = runnerFor({ stream, commit: true, tick: true });
  const spec = specOn(fakeRepo(), { account: 'main' });
  runner.start(spec);
  await ended(runner, spec.id);
  const [sample, ...rest] = runner.usage();
  assert.deepEqual(rest, []);
  assert.deepEqual([sample.attempt, sample.account, sample.costUsd], [spec.id, 'main', 0.25]);
  runner.forget({ attempts: [], usage: sample.at, logs: [] });
  assert.deepEqual(runner.usage(), []);
});

test('an attempt that ends on a limit event is requeued for usage, not failed', async () => {
  const resetAt = Math.floor(Date.now() / 1000) + 3600;
  const { runner } = runnerFor({ stream: [{ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: resetAt } }, { type: 'result', is_error: true, result: `Claude AI usage limit reached|${resetAt}` }], exit: 1 });
  const spec = specOn(fakeRepo());
  runner.start(spec);
  const got = await ended(runner, spec.id);
  assert.deepEqual([got.state, got.why], ['requeued', 'usage']);
  assert.deepEqual(runner.usage().map((s) => s.limit), [{ resetAt: resetAt * 1000 }, { resetAt: resetAt * 1000 }], 'the event is a limit, and so are the words of the error result (2.3)');
});

const codexOrder = { name: 'quick', runner: 'codex', model: 'gpt-5-codex', effort: 'low', argv: ['node', AGENT, '{file}'] };

test('2.3: a Codex attempt that ends with "try again at 3:05 PM." is requeued for usage, its account paused until then', async () => {
  const { runner } = runnerFor({ stream: [{ type: 'turn.started' }, { type: 'error', message: "You've hit your usage limit. Upgrade to Pro or try again at 3:05 PM." }], exit: 1 });
  const spec = specOn(fakeRepo(), { agent: codexOrder, account: 'team' });
  const before = Date.now();
  runner.start(spec);
  const got = await ended(runner, spec.id);
  assert.deepEqual([got.state, got.why], ['requeued', 'usage']);
  const [sample] = runner.usage();
  const at305 = new Date(sample.at);
  at305.setHours(15, 5, 0, 0);
  if (at305.getTime() < sample.at) at305.setDate(at305.getDate() + 1);
  assert.deepEqual([sample.account, sample.limit], ['team', { resetAt: at305.getTime() }]);
  assert.ok(sample.at >= before);
  const paused = pace({ samples: [sample], account: { label: 'team', kind: 'subscription', monthlyCapUsd: null }, now: sample.at + 1 });
  assert.deepEqual(paused, { kind: 'paused', resetAt: at305.getTime() });
});

test('2.3: "quota exceeded" from an OpenCode agent is a limit: requeued, not failed', async () => {
  const { runner } = runnerFor({ stream: ['Error: quota exceeded for this model'], exit: 1 });
  const spec = specOn(fakeRepo(), { agent: { name: 'wide', runner: 'opencode', model: null, effort: null, argv: ['node', AGENT, '{file}'] }, account: 'spare' });
  runner.start(spec);
  const got = await ended(runner, spec.id);
  assert.deepEqual([got.state, got.why], ['requeued', 'usage']);
  assert.deepEqual(runner.usage().map((s) => [s.account, s.limit]), [['spare', { resetAt: null }]]);
});

test('a limit a runner prints on stderr is read as one printed on stdout; its other stderr lines are never findings', async () => {
  const codex = runnerFor({ stderr: ["Error: You've hit your usage limit. Upgrade to Pro or try again at 3:05 PM."], exit: 1 }).runner;
  const one = specOn(fakeRepo(), { agent: codexOrder, account: 'team' });
  codex.start(one);
  assert.deepEqual(await ended(codex, one.id).then((got) => [got.state, got.why]), ['requeued', 'usage']);
  assert.deepEqual(codex.usage().map((s) => s.account), ['team']);
  const claude = runnerFor({ stderr: ['API Error: 429 rate limit exceeded'], exit: 1 }).runner;
  const two = specOn(fakeRepo(), { agent: { name: 'careful', runner: 'claude', model: 'opus', effort: 'high', argv: ['node', AGENT, '{file}'] }, account: 'main' });
  claude.start(two);
  assert.deepEqual(await ended(claude, two.id).then((got) => [got.state, got.why]), ['requeued', 'usage']);
  const repo = fakeRepo();
  const work = specOn(repo);
  const worker = runnerFor({ commit: true, tick: true }).runner;
  worker.start(work);
  const { head } = await ended(worker, work.id);
  const reviewer = runnerFor({ stream: [{ type: 'result', result: 'finding: the table has no index' }], stderr: ['finding: a warning of the command, not the reviewer'] }).runner;
  reviewer.start({ ...work, id: 'atlas/billing/2.2/a2', kind: 'review', branch: null, from: head, base: work.from, agent: { name: 'careful', runner: 'claude', model: 'opus', effort: 'high', argv: ['node', AGENT, '{file}'] } });
  assert.deepEqual((await ended(reviewer, 'atlas/billing/2.2/a2')).findings, ['the table has no index']);
});

test('2.3: a Claude review still gives its findings, and a Codex review its last agent message\'s', async () => {
  const repo = fakeRepo();
  const work = specOn(repo);
  const { runner } = runnerFor({ commit: true, tick: true });
  runner.start(work);
  const { head } = await ended(runner, work.id);
  const review = { ...work, kind: 'review', branch: null, from: head, base: work.from };
  const claude = runnerFor({ stream: [{ type: 'assistant', message: { content: 'finding: a thought, not the verdict' } }, { type: 'result', result: 'Read it.\nfinding: the table has no index' }] }).runner;
  claude.start({ ...review, id: 'atlas/billing/2.2/a2', agent: { name: 'careful', runner: 'claude', model: 'opus', effort: 'high', argv: ['node', AGENT, '{file}'] } });
  assert.deepEqual((await ended(claude, 'atlas/billing/2.2/a2')).findings, ['the table has no index']);
  const codex = runnerFor({ stream: [{ type: 'item.completed', item: { type: 'reasoning', text: 'finding: not said' } }, { type: 'item.completed', item: { type: 'agent_message', text: 'finding: the page has no title' } }, { type: 'turn.completed', usage: { input_tokens: 5, output_tokens: 6 } }] }).runner;
  codex.start({ ...review, id: 'atlas/billing/2.2/a3', agent: codexOrder });
  assert.deepEqual((await ended(codex, 'atlas/billing/2.2/a3')).findings, ['the page has no title']);
  assert.deepEqual(codex.usage().map((s) => s.tokens), [{ input: 5, output: 6, cacheRead: 0, cacheWrite: 0 }]);
});

test('a project command and the default agent go through the same runner, limits and checks', async () => {
  const bin = temp('bin');
  writeFileSync(join(bin, 'claude'), `#!/bin/sh\nexec node ${AGENT} "$@"\n`);
  chmodSync(join(bin, 'claude'), 0o755);
  const commands = [['scripted', `node ${AGENT} --instructions {file}`], ['default', null]];
  const cases = [
    ['done', { commit: true, tick: true }, {}],
    ['not ticked', { commit: true }, {}],
    ['time limit', { sleepMs: 20_000 }, { timeLimitMs: 500 }],
    ['red tests', { commit: true, tick: true }, { tests: { full: 'false', folders: {} } }],
    ['protected', { commit: true, tick: true }, { folders: ['.runline'] }],
  ];
  const outcomes = await Promise.all(commands.flatMap(([label, command]) => cases.map(async ([name, plan, more]) => {
    const { runner } = runnerFor(plan, { env: { PATH: `${bin}:${process.env.PATH}` } });
    const spec = specOn(fakeRepo(), { command, ...more });
    runner.start(spec);
    const got = await ended(runner, spec.id);
    return [label, name, got.state, got.reason?.kind ?? null];
  })));
  const of = (label) => outcomes.filter(([l]) => l === label).map(([, ...rest]) => rest);
  assert.deepEqual(of('scripted'), [['done', 'done', null], ['not ticked', 'failed', 'not-ticked'], ['time limit', 'failed', 'time-limit'], ['red tests', 'failed', 'tests-red'], ['protected', 'failed', 'checks-red']]);
  assert.deepEqual(of('default'), of('scripted'));
});

/** Alive, and not a zombie waiting for its parent. ps reads the same on macOS and Linux. */
const alive = (pid) => {
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  const got = spawnSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8' });
  return got.status === 0 && !got.stdout.trim().startsWith('Z');
};

test('an agent left alive by a crash of the machine\'s process is stopped, with its children, when the runner starts again', { timeout: 60_000 }, async () => {
  const ORPHAN = join(import.meta.dirname, 'fakes/orphan.mjs');
  const folder = temp('machine');
  const pids = join(temp('pids'), 'pids');
  const spec = specOn(fakeRepo(), { command: `node ${ORPHAN} agent ${pids}` });
  const specFile = join(temp('spec'), 'spec.json');
  writeFileSync(specFile, JSON.stringify(spec));
  const machine = spawn(process.execPath, [ORPHAN, 'machine', specFile, folder], { stdio: 'ignore' });
  const end = Date.now() + 30_000;
  while (!existsSync(pids) || !readFileSync(pids, 'utf8').endsWith('\n')) {
    if (Date.now() > end) throw new Error('the agent never started');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  const [agent, child] = readFileSync(pids, 'utf8').trim().split(' ').map(Number);
  machine.kill('SIGKILL');
  await new Promise((resolve) => machine.once('exit', resolve));
  try {
    assert.ok(alive(agent) && alive(child), 'the crash left the agent and its child running');
    const runner = createRunner({ clock, folder, env: { PATH: process.env.PATH } });
    for (const deadline = Date.now() + 15_000; alive(agent) || alive(child);) {
      if (Date.now() > deadline) throw new Error(`still alive: agent ${alive(agent)}, child ${alive(child)}`);
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.deepEqual(runner.report().map((r) => [r.id, r.state, r.why]), [[spec.id, 'requeued', 'lost']]);
  } finally {
    for (const pid of [agent, child]) {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {}
    }
  }
});

test('review findings and red test output are redacted before they enter the report; the runner\'s files are 0600', async () => {
  const secret = ['sk', '_live_', '4f9a8b7c6d5e4f3a2b1c0d9e'].join('');
  const repo = fakeRepo();
  const work = specOn(repo);
  const { runner } = runnerFor({ commit: true, tick: true });
  runner.start(work);
  const { head } = await ended(runner, work.id);
  const review = { ...work, id: 'atlas/billing/2.2/a2', kind: 'review', branch: null, from: head, base: work.from };
  const { runner: reviewer, folder } = runnerFor({ stream: [{ type: 'result', result: `finding: apps/config.js holds ${secret}` }] });
  reviewer.start(review);
  const said = await ended(reviewer, review.id);
  assert.equal(said.findings.length, 1);
  assert.ok(!said.findings[0].includes(secret), said.findings[0]);
  const dir = join(folder, '.runline', 'attempts', review.id.replaceAll('/', '_'));
  for (const file of ['state.json', 'log']) assert.equal(statSync(join(dir, file)).mode & 0o777, 0o600, file);
  const { runner: red } = runnerFor({ commit: true, tick: true });
  const spec = specOn(fakeRepo(), { tests: { full: `node -e process.stdout.write("PAYMENT_TOKEN=${secret}");process.exit(1)`, folders: {} } });
  red.start(spec);
  const got = await ended(red, spec.id);
  assert.equal(got.reason?.kind, 'tests-red');
  assert.ok(!got.reason.output.includes(secret), got.reason.output);
});

test('the runner tells when an attempt ends, so the machine reports it at once', async () => {
  const folder = temp('machine');
  const ends = [];
  const runner = createRunner({ clock, folder, env: { PATH: process.env.PATH, FAKE_AGENT: JSON.stringify({ commit: true, tick: true }) }, onEnd: (why) => ends.push(why) });
  const spec = specOn(fakeRepo());
  runner.start(spec);
  assert.deepEqual(ends, []);
  await ended(runner, spec.id);
  assert.deepEqual(ends, ['attempt']);
});

test('a done attempt says the tree its own tests ran on and the command, only when the worktree held exactly its commit', async () => {
  const clean = runnerFor({ commit: true, tick: true });
  const repo = fakeRepo();
  const spec = specOn(repo);
  clean.runner.start(spec);
  const got = await ended(clean.runner, spec.id);
  assert.equal(got.state, 'done');
  const tree = gitSync(repo.remote, 'rev-parse', `${got.head}^{tree}`);
  const env = suiteEnvId(checkEnv({ PATH: process.env.PATH }, { keep: [], remove: spec.removeEnv, home: '', tmp: '', attempt: spec.id }));
  assert.deepEqual(got.tested, [{ command: 'true', tree, env }]);

  const dirty = runnerFor({ commit: true, tick: true, leave: 'scratch.txt' });
  const other = specOn(fakeRepo());
  dirty.runner.start(other);
  const left = await ended(dirty.runner, other.id);
  assert.equal(left.state, 'done');
  assert.equal(left.tested, undefined, 'a file left beside the commit: what ran is not the tree of the commit');
});

test('a file git ignores, left beside the commit, is not the tree of the commit either: nothing is said tested', async () => {
  const { runner } = runnerFor({ commit: true, tick: true, leave: 'scratch.txt' });
  const repo = fakeRepo({ files: { '.gitignore': 'scratch.txt\n' } });
  const spec = specOn(repo);
  runner.start(spec);
  const got = await ended(runner, spec.id);
  assert.equal(got.state, 'done');
  assert.equal(got.tested, undefined, 'the merge\'s copy has no such file: the agent could have planted it to make the suite pass');
});

test('a machine runs the full suite as the merge runs it: from nothing but PATH, LANG and guard.mergeEnv, marked as the attempt', async () => {
  const env = { DEPLOY_TOKEN: 'release-only-value', CI: '1' };
  const { runner } = runnerFor({ commit: true, tick: true }, { env });
  const full = 'test -z "$DEPLOY_TOKEN" && test "$CI" = 1 && test "$RUNLINE_ATTEMPT" = atlas/billing/2.2/a1 && test -z "$FAKE_AGENT" && test -z "$(ls -A "$HOME")"';
  const spec = specOn(fakeRepo(), { tests: { full, folders: {} }, mergeEnv: ['CI'] });
  runner.start(spec);
  const got = await ended(runner, spec.id);
  assert.equal(got.state, 'done', JSON.stringify(got.reason));
  assert.equal(got.tested[0].env, suiteEnvId(checkEnv({ PATH: process.env.PATH, CI: '1' }, { keep: ['CI'], remove: spec.removeEnv, home: '', tmp: '', attempt: spec.id })));
  assert.notEqual(got.tested[0].env, suiteEnvId(checkEnv({ PATH: process.env.PATH, CI: '2' }, { keep: ['CI'], remove: spec.removeEnv, home: '', tmp: '', attempt: spec.id })), 'another value of a name the merge gives: another environment');
});

// ---------------------------------------------------------------- the fix loop on the machine (runline-runners 3.1, 3.3, 3.4)

test('3.1: red owned tests fail with the red command and keep the pushed head, so a fix starts there', async () => {
  const { runner } = runnerFor({ commit: true, tick: true });
  const repo = fakeRepo();
  const spec = specOn(repo, { tests: { full: 'true', folders: { 'packages/db': 'echo db-suite-red && exit 1' } } });
  runner.start(spec);
  const got = await ended(runner, spec.id);
  assert.deepEqual([got.state, got.reason.kind, got.reason.command], ['failed', 'tests-red', 'echo db-suite-red && exit 1']);
  repo.git('fetch', '-q', 'origin');
  assert.equal(got.head, repo.git('rev-parse', `origin/${spec.branch}`), 'the head it reports is the one it pushed');
  const nothing = runnerFor({ commit: true, tick: false }).runner;
  const bare = specOn(fakeRepo(), { id: 'atlas/billing/2.2/a2', branch: 'run/billing/2.2/a2' });
  nothing.start(bare);
  assert.equal((await ended(nothing, bare.id)).head, undefined, 'a failure before the tick has no head to fix from');
});

test('3.3: the named checks of a task run after its owned tests, in order; a red one gives a fix its command and its last 60 lines', async () => {
  const out = temp('checks');
  const checks = [
    { name: 'types', command: `echo types >> ${out}/ran` },
    { name: 'e2e', command: `echo e2e >> ${out}/ran; for i in $(seq 1 80); do echo "paging line $i"; done; exit 1` },
    { name: 'lint', command: `echo lint >> ${out}/ran` },
  ];
  const { runner } = runnerFor({ commit: true, tick: true });
  const repo = fakeRepo();
  const spec = specOn(repo, { tests: { full: 'true', folders: { 'packages/db': `echo owned >> ${out}/ran` } }, checks });
  runner.start(spec);
  const got = await ended(runner, spec.id);
  assert.deepEqual(readFileSync(join(out, 'ran'), 'utf8').split('\n').filter(Boolean), ['owned', 'types', 'e2e'], 'after the owned tests, in order, up to the red one');
  assert.deepEqual([got.state, got.reason.kind, got.reason.name, got.reason.command], ['failed', 'named-check-red', 'e2e', checks[1].command]);
  assert.ok(got.head, 'its pushed head is kept');
  const found = foundOf({ life: { state: 'failed', endedAt: 1, reason: got.reason, head: got.head } });
  const fix = instructions({ ...spec, id: 'atlas/billing/2.2/a2', kind: 'fix', from: got.head, found });
  assert.match(fix, /The check e2e was red after the work at/);
  assert.match(fix, /\$ echo e2e >> /);
  assert.match(fix, /paging line 80\n/);
  assert.equal(found.output.split('\n').length, 60);

  const green = runnerFor({ commit: true, tick: true }).runner;
  const ok = specOn(fakeRepo(), { checks: [{ name: 'types', command: 'true' }] });
  green.start(ok);
  assert.equal((await ended(green, ok.id)).state, 'done');
});

/** An agent that merges the head it was told into its branch, or that only commits its work. */
function merger(dir, { merges }) {
  const file = join(dir, 'merger.mjs');
  writeFileSync(file, `import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
const text = readFileSync(process.argv.at(-1), 'utf8');
const onto = text.match(/git merge ([0-9a-f]{40})/)[1];
const git = (...args) => execFileSync('git', ['-c', 'user.name=agent', '-c', 'user.email=agent@atlas.example', '-c', 'commit.gpgsign=false', ...args]);
${merges ? "try { git('merge', '-q', '--no-edit', onto); } catch { git('checkout', '--ours', '--', 'packages/db/table.txt'); git('add', '-A'); git('commit', '-q', '--no-edit'); }" : "writeFileSync('packages/db/table.txt', 'mine, still'); git('commit', '-qam', 'not merged');"}
`);
  return `node ${file}`;
}

test('3.4: a fix told a conflict is done only when the integration head it was told is in its history', async () => {
  const repo = fakeRepo();
  const work = specOn(repo);
  repo.write({ 'packages/db/table.txt': 'mine\n' });
  repo.git('checkout', '-q', '-b', 'run/billing/2.2/a1');
  repo.write({ 'openspec/changes/billing/tasks.md': `${repo.git('show', `${work.from}:openspec/changes/billing/tasks.md`).replace('- [ ] 2.2', '- [x] 2.2')}\n` });
  const head = repo.commit('billing 2.2: the table', 'run/billing/2.2/a1');
  repo.git('checkout', '-q', repo.integration);
  // the integration branch also changed a protected file and the task list: merged in, neither is the fix's own change
  repo.write({ 'packages/db/table.txt': 'theirs\n', '.runline/notes.md': 'a person wrote this\n', 'openspec/changes/billing/tasks.md': `<!-- read by another item -->\n${repo.git('show', `${work.from}:openspec/changes/billing/tasks.md`)}\n` });
  const onto = repo.commit('another item: the table', repo.integration);
  repo.git('push', '-q', 'origin', repo.integration, 'run/billing/2.2/a1');
  const found = { cause: 'conflict', onto, files: ['packages/db/table.txt'] };
  const fixOf = (id, command) => ({ ...work, id, kind: 'fix', branch: `run/billing/2.2/${id.split('/').at(-1)}`, from: head, base: work.from, found, command });

  const lazy = runnerFor({}).runner;
  const unmerged = fixOf('atlas/billing/2.2/a3', merger(temp('agent'), { merges: false }));
  lazy.start(unmerged);
  const refused = await ended(lazy, unmerged.id);
  assert.deepEqual([refused.state, refused.reason], ['failed', { kind: 'conflict-unresolved', onto }]);

  const fixer = runnerFor({}).runner;
  const merged = fixOf('atlas/billing/2.2/a4', merger(temp('agent'), { merges: true }));
  fixer.start(merged);
  const got = await ended(fixer, merged.id);
  assert.equal(got.state, 'done', JSON.stringify(got));
  repo.git('fetch', '-q', 'origin');
  assert.equal(spawnSync('git', ['merge-base', '--is-ancestor', onto, got.head], { cwd: repo.folder }).status, 0);
});

test('what an agent leaves running from its checkout, even out of its process group, is stopped when the attempt ends', async () => {
  const place = temp('left');
  const pidFile = join(place, 'pid');
  // a dev server as an agent starts one: detached, so out of the agent's group, run from a file of the checkout
  const agent = join(place, 'agent.mjs');
  writeFileSync(agent, [
    "import { spawn } from 'node:child_process';",
    "import { writeFileSync } from 'node:fs';",
    "import { join } from 'node:path';",
    "const server = join(process.cwd(), 'server.mjs');",
    "writeFileSync(server, 'setInterval(() => {}, 1000);');",
    "const child = spawn(process.execPath, [server], { detached: true, stdio: 'ignore' });",
    `writeFileSync(${JSON.stringify(pidFile)}, String(child.pid));`,
    'child.unref();',
  ].join('\n'));
  const { runner } = runnerFor({});
  const spec = specOn(fakeRepo(), { command: `node ${agent}` });
  runner.start(spec);
  await ended(runner, spec.id);
  const pid = Number(readFileSync(pidFile, 'utf8'));
  const alive = () => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };
  const end = Date.now() + 10_000;
  while (alive() && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(alive(), false, 'the server the agent left is stopped');
});
