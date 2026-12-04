// Script and research tasks and evidence end to end (runline-runners, part Q): the real
// coordinator, machines, runner and merger on the world of e2e/world.js, the agents scripted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { STATUS_FILE } from '../../src/work/coordinator.js';
import { workMain } from '../../src/work/cli.js';
import { gitSync } from './fakes/repo.js';
import { world } from './e2e/world.js';

const attemptsOf = (w, item) => w.state.list('attempts', (a) => a.item === item).sort((a, b) => a.n - b.n);
const merged = (w, item) => w.state.list('merges', (m) => m.item === item && m.life.state === 'merged').length > 0;

test('4.1 e2e: a task on a script agent runs the script, the runner commits it ticked, and it merges with no review attempt', { timeout: 120_000 }, async (t) => {
  const w = world({
    small: true,
    use: { codegen: { runner: 'script', command: 'sh gen.sh' } },
    tags: { '1.1': '[agent: codegen]' },
    files: { 'gen.sh': 'mkdir -p db && echo "generated" > db/client.txt\n' },
  });
  t.after(w.cleanup);
  await w.until(() => merged(w, 'atlas/billing/1.1'));
  assert.deepEqual(attemptsOf(w, 'atlas/billing/1.1').map((a) => [a.kind, a.life.state]), [['work', 'done']], 'no review attempt');
  assert.match(w.remote('refs/heads/integ/main:db/client.txt'), /^[0-9a-f]{40}$/, 'what the script wrote is merged');
  assert.match(w.tasksOn('billing'), /^- \[x\] 1\.1 Add the accounts table \[agent: codegen\]$/m);
  const [{ commit }] = w.mergesOnBranch().filter((m) => m.item === 'atlas/billing/1.1');
  assert.ok(commit);
});

test('a script task\'s merge review, with two runners declared and an account of one only, runs on the runner that can be placed', { timeout: 120_000 }, async (t) => {
  const w = world({
    small: true,
    use: { codegen: { runner: 'script', command: 'sh gen.sh' }, quick: { runner: 'codex', command: 'codex-is-not-here {file}' } },
    tags: { '1.1': '[agent: codegen]' },
    files: { 'gen.sh': 'mkdir -p db && echo "generated" > db/client.txt\n' },
  });
  t.after(w.cleanup);
  await w.until(() => merged(w, 'atlas/billing/1.1') || w.state.list('merges', (m) => m.item === 'atlas/billing/1.1' && m.life.state === 'red').length > 0);
  assert.deepEqual(w.state.list('merges', (m) => m.item === 'atlas/billing/1.1').map((m) => m.life.state), ['merged'], 'no merge review on codex, which no machine holds');
});

test('4.2 and 4.3 e2e: a [research] task is told kind research, writes its document, is reviewed, merges, and the next task starts on it', { timeout: 120_000 }, async (t) => {
  const w = world({ small: true, tags: { '1.1': '[research]' } });
  t.after(w.cleanup);
  await w.until(() => merged(w, 'atlas/billing/1.2'));
  const runs = readFileSync(join(w.dirs.agent, 'runs'), 'utf8');
  assert.match(runs, /^atlas\/billing\/1\.1\/a1 research$/m, 'the scripted agent read its kind from the head lines');
  assert.deepEqual(attemptsOf(w, 'atlas/billing/1.1').map((a) => [a.kind, a.life.state]), [['work', 'done'], ['review', 'reviewed']], 'reviewed like any work');
  const doc = 'openspec/changes/billing/research/1.1.md';
  assert.match(gitSync(w.repo.remote, 'show', `refs/heads/integ/main:${doc}`), /Answered by atlas\/billing\/1\.1\/a1/);
  const [next] = attemptsOf(w, 'atlas/billing/1.2');
  assert.match(gitSync(w.repo.remote, 'show', `${next.from}:${doc}`), /^# billing 1\.1/, 'task 1.2 starts from a head that holds the document');
});

test('4.2 e2e: a research attempt that also writes code fails with its reason, and the item is tried again', { timeout: 120_000 }, async (t) => {
  const w = world({ small: true, tags: { '1.1': '[research]' }, plan: { 'billing/1.1 research 1': { code: true } } });
  t.after(w.cleanup);
  await w.until(() => merged(w, 'atlas/billing/1.1'));
  const [first] = attemptsOf(w, 'atlas/billing/1.1');
  assert.deepEqual(first.life.reason, { kind: 'research-scope', files: ['code.js'] });
  assert.throws(() => gitSync(w.repo.remote, 'cat-file', '-e', 'refs/heads/integ/main:code.js'), 'its code is never merged');
  assert.equal(attemptsOf(w, 'atlas/billing/1.1')[1].kind, 'work', 'a failure, not a fix: the next work starts from the integration head');
});

test('5.1 and 5.2 e2e: what proved an item is on its merge commit as Tested: trailers, and a lost state reads them back', { timeout: 120_000 }, async (t) => {
  const w = world({ small: true });
  t.after(w.cleanup);
  await w.until(() => merged(w, 'atlas/billing/1.1'));
  const [work] = attemptsOf(w, 'atlas/billing/1.1');
  assert.deepEqual(work.life.evidence.map((e) => [e.command, e.code, e.head, e.tail]), [['sh test.sh db', 0, work.life.head, 'suite of db: ok']], 'the runner\'s record of its owned tests');
  const row = w.state.list('merges', (m) => m.item === 'atlas/billing/1.1')[0];
  const message = gitSync(w.repo.remote, 'log', '-1', '--format=%B', row.life.commit);
  assert.match(message, /^Merge atlas\/billing\/1\.1 \(atlas\/billing\/1\.1\/a1\)\n\nTested: sh test\.sh db, exit 0, \d+s\nTested: sh test\.sh, exit 0, \d+s$/);
  assert.equal(w.integrationHead(), w.mergesOnBranch().at(-1).commit);
  const before = row.life.evidence.map(({ command, code }) => ({ command, code }));
  await w.restart({ deleteState: true });
  await w.round();
  const rebuilt = w.state.list('merges', (m) => m.item === 'atlas/billing/1.1')[0];
  assert.deepEqual(rebuilt.life.evidence.map(({ command, code, tail, tree }) => ({ command, code, tail, tree })), before.map((one) => ({ ...one, tail: '', tree: null })), 'the same commands and codes, without the lines');
});

test('5.3 e2e: status.json gives each item\'s last evidence and each merge\'s, and runline work report lists them per merged task', { timeout: 120_000 }, async (t) => {
  // 1.2 stays red through its two fix rounds, then a new work merges it
  const red = { red: true };
  const w = world({ small: true, plan: { 'billing/1.2 work 1': red, 'billing/1.2 fix 1': red, 'billing/1.2 fix 2': red } });
  t.after(w.cleanup);
  const status = () => JSON.parse(readFileSync(join(w.root, STATUS_FILE), 'utf8'));
  const openOf = () => (existsSync(join(w.root, STATUS_FILE)) ? status().items.find((i) => i.id === 'atlas/billing/1.2') : null);
  await w.until(() => openOf()?.evidence.length > 0); // written every 15 s of the coordinator's clock
  const open = openOf();
  assert.deepEqual(open.evidence.map((e) => [e.command, e.code, e.tail]), [['sh test.sh db', 1, 'suite of db: RED is refused']], 'the red tests of its last attempt, with their lines');
  const done = status().merged.find((m) => m.item === 'atlas/billing/1.1');
  assert.deepEqual(done.evidence.map((e) => [e.command, e.code]), [['sh test.sh db', 0], ['sh test.sh', 0]]);
  await w.until(() => merged(w, 'atlas/billing/1.2'));
  const out = [];
  const code = await workMain(['report', '--root', w.root], { print: (text) => out.push(text), complain: (text) => out.push(text), cwd: w.root, hostname: 'alpha' });
  assert.equal(code, 0, out.join(''));
  assert.match(out.join(''), /tested, per merged task:\n {2}atlas\/billing\/1\.1 {2}sh test\.sh db: exit 0, \d+ s; sh test\.sh: exit 0, \d+ s\n {2}atlas\/billing\/1\.2 {2}sh test\.sh db: exit 0, \d+ s; sh test\.sh: exit 0, \d+ s\n/);
});
