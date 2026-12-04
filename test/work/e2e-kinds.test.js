// Script and research tasks and evidence end to end (runline-runners, part Q): the real
// coordinator, machines, runner and merger on the world of e2e/world.js, the agents scripted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { argvOf } from '../../src/work/core/runners.js';
import { gitSync } from './fakes/repo.js';
import { world } from './e2e/world.js';

/** Part P orders a spec's agent from the runner table; until it lands a script cannot be ordered from work.yaml. */
const ordersAgents = (() => {
  try {
    argvOf({ name: 'codegen', runner: 'script', model: null, effort: null, command: 'true' });
    return true;
  } catch {
    return false;
  }
})();
const NEEDS_P = !ordersAgents && 'needs part P: the coordinator does not order spec.agent yet';

const attemptsOf = (w, item) => w.state.list('attempts', (a) => a.item === item).sort((a, b) => a.n - b.n);
const merged = (w, item) => w.state.list('merges', (m) => m.item === item && m.life.state === 'merged').length > 0;

test('4.1 e2e: a task on a script agent runs the script, the runner commits it ticked, and it merges with no review attempt', { skip: NEEDS_P, timeout: 120_000 }, async (t) => {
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
