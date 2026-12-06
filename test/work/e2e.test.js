// runline work from end to end (docs/work-architecture.md), with no fake of its own parts: the
// real coordinator, sync, machine agents, runner, queue, placement, merger, ctl and stage runner,
// on a real git remote. Faked: ssh (the forced command), the agent (a script), the machines'
// readings and the clock (test/work/e2e/world.js). The main run, then each fault alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ITEMS, ORDER, world } from './e2e/world.js';
import { whereIs } from '../../src/work/core/release.js';
import { readWork } from '../../src/work/core/work-file.js';
import { gitSync } from './fakes/repo.js';
import { LEASE_MS } from '../../src/work/core/types.js';
import { workMain } from '../../src/work/cli.js';
import { recordOf } from '../../src/work/proof.js';
import { reportLines, reportOf } from '../../src/work/core/proof.js';
import { STATE_FILE, openState } from '../../src/work/state.js';
import { localFolder, runLocal } from '../../src/work/local.js';
import { runCtl } from '../../src/work/ctl.js';

/** Every item merged once, on the branch and in the state. */
function assertMergedOnce(w, items) {
  const onBranch = w.mergesOnBranch().map((m) => m.item);
  assert.deepEqual(onBranch.toSorted(), items.toSorted(), 'each item has one merge commit on the integration branch');
  const rows = w.state.list('merges', (m) => m.life.state === 'merged');
  assert.deepEqual(rows.map((m) => m.item).toSorted(), items.toSorted(), 'each item has one merged row');
  for (const change of new Set(items.map((i) => i.split('/')[1]))) assert.doesNotMatch(w.tasksOn(change), /- \[ \]/, `every task of ${change} is ticked`);
}

/** No work or fix attempt id was run twice by an agent, on any machine. */
function assertRanOnce(w) {
  const runs = readFileSync(join(w.dirs.agent, 'runs'), 'utf8').split('\n').filter((line) => / (work|fix)$/.test(line)).map((line) => line.split(' ')[0]);
  assert.deepEqual(runs.filter((id, i) => runs.indexOf(id) !== i), [], 'each attempt ran once');
}

/** Production deploys only what staging passed, only after maya approved that commit. */
async function approveAll(w) {
  for (const run of w.runsOf('production').filter((r) => r.life.state === 'awaiting-approval')) {
    assert.ok(!w.deploys().some((d) => d.stage === 'production' && d.commit === run.commit), 'nothing reaches production before its approval');
    const got = await w.ctl(['approve', '--project', 'atlas', '--stage', 'production', '--commit', run.commit], 'maya');
    assert.equal(got.code, 0, got.out);
  }
}

/** Every item merged, and production passed the head of the integration branch. */
const released = (w, items) => () => w.mergesOnBranch().length === items.length && w.runsOf('production').some((r) => r.commit === w.integrationHead() && r.life.state === 'passed');

test('every open task is merged once, in order, and one commit goes from development to production after maya approves it', async (t) => {
  const w = world();
  t.after(w.cleanup);
  const startedAt = w.clock.now();
  await w.until(released(w, ITEMS), { each: () => approveAll(w) });

  assertMergedOnce(w, ITEMS);
  assertRanOnce(w);
  const order = w.mergesOnBranch().map((m) => m.item);
  for (const [before, after] of ORDER) assert.ok(order.indexOf(before) < order.indexOf(after), `${before} merges before ${after}`);
  assert.deepEqual(w.violations, [], 'two items never own one folder at once');

  const migrations = gitSync(w.repo.remote, 'ls-tree', '--name-only', 'refs/heads/integ/main', 'db/migrations/').split('\n');
  assert.deepEqual(migrations.map((f) => f.split('/').at(-1).slice(0, 4)), ['0001', '0002', '0003'], 'each migration has its own number');
  const numbers = w.state.list('reservations').map((r) => r.number);
  assert.deepEqual(numbers.toSorted(), [...new Set(numbers)].toSorted(), 'no number reserved twice');
  assert.ok(w.state.list('reservations').every((r) => r.state === 'merged'));

  const head = w.integrationHead();
  const deploys = w.deploys();
  assert.equal(deploys.filter((d) => d.stage === 'development').at(-1).commit, head, 'development received the last merged commit');
  const passed = (stage) => new Set(w.runsOf(stage).filter((r) => r.life.state === 'passed').map((r) => r.commit));
  for (const { commit } of deploys.filter((d) => d.stage === 'production')) {
    assert.ok(passed('staging').has(commit), 'production deploys only a commit staging passed');
    const approval = w.state.list('approvals').find((a) => a.stage === 'production' && a.commit === commit);
    assert.deepEqual([approval.by, approval.verdict], ['maya', 'approve']);
  }
  assert.ok(passed('production').has(head) && passed('staging').has(head), 'staging then production received the same last commit');
  assert.equal(gitSync(w.repo.remote, 'rev-parse', 'refs/heads/env/production'), head, 'the stage branch is where production is');

  const status = await w.ctl(['status'], 'sam');
  assert.equal(status.code, 0);
  assert.match(status.out, new RegExp(`^live in production: ${ITEMS.join(', ')}$`, 'm'), 'ctl status says where each task is live');
  const { stages } = readWork(gitSync(w.repo.remote, 'show', 'refs/heads/integ/main:.runline/work.yaml')).work.release;
  const contains = (ancestor, commit) => {
    try {
      return gitSync(w.repo.remote, 'merge-base', '--is-ancestor', ancestor, commit) === '';
    } catch {
      return false;
    }
  };
  for (const merge of w.state.list('merges', (m) => m.life.state === 'merged')) {
    const where = whereIs({ mergeCommit: merge.life.commit, stages, runs: w.state.list('stageRuns'), contains });
    assert.equal(where?.stage, 'production', `the release record says ${merge.item} is live in production`);
  }
  assert.ok(w.state.list('events', (e) => e.item === null && e.stage === 'production' && e.state === 'passed').length >= 1, 'the release record holds the passed production run');
  assert.ok(existsSync(join(w.root, '.runline/notes.txt')), 'the person\'s checkout is left as it was');
  assert.ok(w.clock.now() - startedAt < 3_600_000, 'the whole run took less than an hour of the clock');
});

// ---------------------------------------------------------------- the faults, each alone, on billing 1.1 and 1.2

const SMALL = ['atlas/billing/1.1', 'atlas/billing/1.2'];
const attemptsOf = (w, item) => w.state.list('attempts', (a) => a.item === item).sort((a, b) => a.n - b.n);
const finish = async (w) => {
  await w.until(released(w, SMALL), { each: () => approveAll(w) });
  assertMergedOnce(w, SMALL);
  assertRanOnce(w);
  assert.deepEqual(w.violations, []);
};

test('a machine that stops answering mid attempt: the item resumes on the other from the pushed commit, the old attempt is told to stop, nothing merges twice', async (t) => {
  const w = world({ small: true, plan: { 'billing/1.1 work 1': { hang: true } } });
  t.after(w.cleanup);
  const first = 'atlas/billing/1.1/a1';
  await w.until(() => Boolean(w.state.get('attempts', first)?.pushed));
  const lost = w.state.get('attempts', first);
  const other = lost.machine === 'alpha' ? 'beta' : 'alpha';
  assert.equal(lost.life.state, 'running');
  w.machines[lost.machine].transport.cut = true;
  await w.clock.advance(LEASE_MS);
  await w.round([other]);
  assert.deepEqual([w.state.get('attempts', first).life.state, w.state.get('attempts', first).life.why], ['requeued', 'lost']);
  await w.round([other]);
  const resumed = attemptsOf(w, 'atlas/billing/1.1').find((a) => a.kind === 'work' && a.n > 1);
  assert.deepEqual([resumed.machine, resumed.from], [other, lost.pushed], 'resumed on the other machine from the last pushed commit');
  assert.equal(w.state.list('attempts', (a) => a.life.state === 'failed').length, 0, 'a lost machine counts no failure');

  w.machines[lost.machine].transport.cut = false;
  await w.round();
  assert.ok(JSON.parse(w.state.get('orders', lost.machine).line).stop.some((s) => s.attempt === first && s.why === 'lost'), 'the old attempt is told to stop');
  await w.round();
  assert.deepEqual(w.machines[lost.machine].runner.running(), [], 'the old machine stopped it');
  await finish(w);
  assert.equal(w.state.get('merges', first), null, 'the lost attempt never merges');
});

test('the coordinator killed in the middle of a tick and restarted reaches the same end', async (t) => {
  // a fixed seed: the tick and the write it dies at are drawn once, the same at every run
  let seed = 20261203;
  const draw = (most) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return 1 + (seed % most);
  };
  const w = world({ small: true });
  t.after(w.cleanup);
  await w.round();
  for (let k = 0; k < 3; k += 1) {
    w.killAt({ tick: draw(4), write: draw(12) });
    await w.until(() => w.kills() === k + 1, { most: 20 });
  }
  await finish(w);
  assert.equal(w.deploys().filter((d) => d.stage === 'production').at(-1).commit, w.integrationHead());
});

test('a deleted state file is rebuilt from the remote and the machines, and the work ends the same', async (t) => {
  // deleted when billing 1.1 is merged and on its way through the stages, and the review of 1.2 asks for a fix
  const w = world({ small: true, plan: { 'billing/1.2 review 1': { findings: ['the invoices table has no index'] } } });
  t.after(w.cleanup);
  await w.until(() => attemptsOf(w, 'atlas/billing/1.2').some((a) => a.kind === 'review' && a.life.state === 'reviewed'));
  await w.restart({ deleteState: true });
  assert.deepEqual(w.state.list('attempts'), [], 'nothing is left of the state');
  await finish(w);
  assert.ok(w.state.get('merges', 'atlas/billing/1.1/a1'), 'the merge of 1.1 came back from the integration branch');
  assertRanOnce(w);
});

test('a state deleted while production waits for its approval: no stage deploys again what it had, and the approval is asked again', async (t) => {
  const w = world({ small: true });
  t.after(w.cleanup);
  // maya approves every commit but the last, which waits for her when the state is lost
  const awaitingHead = () => w.mergesOnBranch().length === 2 && w.runsOf('production').some((r) => r.life.state === 'awaiting-approval' && r.commit === w.integrationHead());
  await w.until(awaitingHead, {
    each: async () => {
      for (const run of w.runsOf('production').filter((r) => r.life.state === 'awaiting-approval' && !awaitingHead())) {
        await w.ctl(['approve', '--project', 'atlas', '--stage', 'production', '--commit', run.commit], 'maya');
      }
    },
  });
  const head = w.integrationHead();
  const before = w.deploys();
  await w.restart({ deleteState: true });
  await w.round();
  for (const stage of ['development', 'staging', 'production']) {
    assert.deepEqual(w.runsOf(stage).map((r) => r.seq), [1], `${stage} is rebuilt as one run, from its branch`);
  }
  await w.until(() => w.runsOf('production').some((r) => r.life.state === 'awaiting-approval'), { most: 10 });
  assert.equal(w.runsOf('production').find((r) => r.life.state === 'awaiting-approval').commit, head, 'the approval of the same commit is asked again');
  assert.deepEqual(w.deploys(), before, 'nothing was deployed again: development and staging keep the commit they passed');
  await finish(w);
  const deployed = (stage) => w.deploys().filter((d) => d.stage === stage && d.commit === head).length;
  assert.deepEqual([deployed('development'), deployed('staging'), deployed('production')], [1, 1, 1]);
});

test('a red merge is undone, its attempt fails, and the item is tried again and merged', async (t) => {
  const w = world({ small: true, plan: { 'billing/1.1 work 1': { poison: true } } });
  t.after(w.cleanup);
  await finish(w);
  const red = w.state.get('merges', 'atlas/billing/1.1/a1');
  assert.equal(red.life.state, 'red');
  assert.match(red.life.output, /POISON is refused/);
  const a1 = w.state.get('attempts', 'atlas/billing/1.1/a1');
  assert.deepEqual([a1.life.state, a1.life.reason.kind], ['failed', 'red-merge']);
  assert.throws(() => gitSync(w.repo.remote, 'show', 'refs/heads/integ/main:db/POISON'), 'the red merge never reached the integration branch');
});

test('a failing first staging check breaks the stage, promotes nothing, and a person repairs it with a later commit', async (t) => {
  const w = world({ small: true, faults: ['staging'] });
  t.after(w.cleanup);
  assert.equal((await w.ctl(['hold', '--item', 'atlas/billing/1.2'], 'maya')).code, 0);
  await w.until(() => w.runsOf('staging').some((r) => r.life.state === 'broken'));
  const failed = w.runsOf('staging').find((r) => r.life.state === 'broken');
  for (let i = 0; i < 3; i += 1) await w.round();
  assert.deepEqual(w.runsOf('production'), [], 'nothing is promoted from a broken stage');
  assert.deepEqual(w.runsOf('staging').map((r) => r.commit), [failed.commit], 'the failed commit is not tried again');
  assert.equal(w.state.list('events', (e) => e.stage === 'staging' && e.state === 'rolling-back').length, 0, 'nothing passed staging before: no way back is run');

  rmSync(join(w.dirs.faults, 'check-staging'));
  assert.equal((await w.ctl(['retry', '--item', 'atlas/billing/1.2'], 'maya')).code, 0);
  await w.until(() => w.integrationHead() !== failed.commit && w.runsOf('development').some((r) => r.commit === w.integrationHead() && r.life.state === 'passed'));
  assert.deepEqual(w.runsOf('staging').map((r) => r.commit), [failed.commit], 'a broken stage takes nothing by itself');
  assert.equal((await w.ctl(['repair', '--project', 'atlas', '--stage', 'staging', '--commit', w.integrationHead()], 'maya')).code, 0);
  await finish(w);
  const promoted = w.runsOf('production').map((r) => r.commit);
  assert.ok(!promoted.includes(failed.commit), 'the failed commit never reaches production');
  assert.ok(promoted.includes(w.integrationHead()), 'the repaired commit does');
});

test('an agent that commits without ticking its task fails, and the next attempt merges it', async (t) => {
  const w = world({ small: true, plan: { 'billing/1.1 work 1': { tick: false } } });
  t.after(w.cleanup);
  await finish(w);
  const a1 = w.state.get('attempts', 'atlas/billing/1.1/a1');
  assert.deepEqual([a1.life.state, a1.life.reason.kind], ['failed', 'not-ticked']);
  assert.ok(gitSync(w.repo.remote, 'rev-parse', 'refs/heads/run/billing/1.1/a1'), 'its branch is kept');
  assert.notEqual(w.state.list('merges', (m) => m.life.state === 'merged' && m.item === 'atlas/billing/1.1')[0].attempt, a1.id);
});

test('an approval by a person the stage does not name, by an attempt, or of another commit is refused and logged; maya\'s goes through', async (t) => {
  const w = world({ small: true });
  t.after(w.cleanup);
  await w.until(() => w.runsOf('production').some((r) => r.life.state === 'awaiting-approval'));
  const waiting = w.runsOf('production').find((r) => r.life.state === 'awaiting-approval');
  const approve = (commit) => ['approve', '--project', 'atlas', '--stage', 'production', '--commit', commit];
  const sam = await w.ctl(approve(waiting.commit), 'sam');
  assert.deepEqual([sam.code, sam.out.trim()], [1, 'refused: sam is not named to approve production: maya may']);
  const agent = await w.ctl(approve(waiting.commit), null, { RUNLINE_ATTEMPT: 'atlas/billing/1.2/a1' });
  assert.equal(agent.code, 1);
  assert.match(agent.out, /an attempt never acts/);
  const other = await w.ctl(approve('f'.repeat(40)), 'maya');
  assert.match(other.out, new RegExp(`production offers ${waiting.commit.slice(0, 12)}; ffffffffffff is not one to approve: staging never passed it`));
  for (let i = 0; i < 3; i += 1) await w.round();
  assert.ok(!w.deploys().some((d) => d.stage === 'production'), 'nothing reached production');
  const log = await w.ctl(['log'], 'maya');
  assert.match(log.out, /sam approve --project atlas --stage production --commit \w{40}: refused, sam is not named/);
  assert.match(log.out, /attempt atlas\/billing\/1\.2\/a1 approve .*: refused, an attempt never acts/);
  assert.match(log.out, /maya approve --project atlas --stage production --commit f{40}: refused, production offers \w{12}; f{12} is not one to approve: staging never passed it/);
  await finish(w);
});

// ---------------------------------------------------------------- merges that take time

/**
 * A round that a tick waiting for a held merge would never end: it fails instead of hanging. The
 * proof is the hold (the merge cannot end while it stands), not the time: the bound only turns a
 * hang into a failure, so it is far above what a round takes on a loaded machine.
 */
async function roundWithin(w, ms = 120_000) {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`a round took more than ${ms} ms: the tick waits for the merge`)), ms);
  });
  try {
    await Promise.race([w.round(), late]);
  } finally {
    clearTimeout(timer);
  }
}

const merging = (w) => w.state.list('merges', (m) => m.life.state === 'merging');

test('a long merge suite holds no tick: attempts are placed and finished while it runs, then it lands once', async (t) => {
  const w = world();
  t.after(w.cleanup);
  // the second merge is held: the first one opened billing 1.2, which must run meanwhile
  await w.until(() => w.state.list('merges', (m) => m.life.state === 'merged').length === 1);
  w.holdSuite(true);
  // the merge started in the step that applied the first may have run its suite before the hold: the held one is the one whose suite waits
  for (let i = 0; !(w.suiteWaits() && merging(w).length); i += 1) {
    if (i > 60) throw new Error('no merge started');
    await roundWithin(w);
  }
  const [held] = merging(w);
  for (let i = 0; i < 12; i += 1) await roundWithin(w);
  assert.deepEqual(merging(w).map((m) => m.attempt), [held.attempt], 'the merge is still running, the only one of the project');
  const during = w.state.list('attempts', (a) => a.orderedAt >= held.life.startedAt && ['done', 'reviewed'].includes(a.life.state));
  assert.ok(during.some((a) => a.kind === 'work'), `work was placed and finished during the merge: ${during.map((a) => a.id).join(', ')}`);
  assert.ok(during.some((a) => a.item !== held.item), 'on other items');
  w.holdSuite(false);
  await w.until(released(w, ITEMS), { each: () => approveAll(w) });
  assertMergedOnce(w, ITEMS);
  assertRanOnce(w);
  assert.deepEqual(w.violations, []);
});

test('the report counts a merge job\'s suite and review as the merge, and an item finished behind it as the merge queue', async (t) => {
  const w = world();
  t.after(w.cleanup);
  await w.until(() => w.state.list('merges', (m) => m.life.state === 'merged').length === 1);
  w.holdSuite(true);
  await w.until(() => w.suiteWaits() && merging(w).length === 1);
  const [held] = merging(w);
  // the suite of this merge takes twelve rounds; other items finish meanwhile and wait behind it
  for (let i = 0; i < 12; i += 1) await roundWithin(w);
  w.holdSuite(false);
  await w.until(released(w, ITEMS), { each: () => approveAll(w) });
  const report = reportOf(recordOf(w.state));
  assert.deepEqual(report.unbalanced, []);
  const row = w.state.get('merges', held.attempt);
  const own = report.items.find((one) => one.item === held.item);
  const states = w.state.list('events', (e) => e.item === held.item).map((e) => e.state);
  assert.ok(states.includes('merging'), `the record says the item was merging while its merge ran: ${states.join(', ')}`);
  assert.equal(own.causes.merge, row.life.at - row.life.startedAt, 'the held merge is counted from its start to the end of its job');
  assert.ok(own.causes.merge >= 12 * 5_000, `${own.causes.merge} ms`);
  const behind = report.items.filter((one) => one.item !== held.item && (one.causes['merge-queue'] ?? 0) >= 5 * 5_000);
  assert.ok(behind.length > 0, `an item waited behind the held merge in the merge queue: ${JSON.stringify(report.items.map((one) => [one.item, one.causes]))}`);
  for (const one of behind) assert.ok((one.causes.merge ?? 0) < own.causes.merge, 'its wait is not counted as its own merge');
});

test('the coordinator dies in the middle of a merge job: the next one runs that merge again, and it lands once', async (t) => {
  const w = world({ small: true });
  t.after(w.cleanup);
  w.holdSuite(true);
  for (let i = 0; !merging(w).length; i += 1) {
    if (i > 60) throw new Error('no merge started');
    await roundWithin(w);
  }
  const [held] = merging(w);
  const tip = w.integrationHead();
  await w.restart({ crash: true });
  assert.deepEqual(merging(w).map((m) => m.attempt), [held.attempt], 'the state still says merging');
  assert.equal(w.integrationHead(), tip, 'the dead job pushed nothing');
  await roundWithin(w);
  assert.deepEqual(merging(w).map((m) => m.attempt), [held.attempt], 'the new coordinator runs the same merge');
  w.holdSuite(false);
  await finish(w);
  assert.equal(w.state.get('merges', held.attempt).life.state, 'merged');
});

test('the coordinator dies while the merge review runs: the review is asked again under a new id, nothing fails, and the merge lands once', async (t) => {
  // review 1 of billing 1.1 is the machine's; review 2 is the merge review, on the coordinator
  const w = world({ small: true, plan: { 'billing/1.1 review 2': { hang: true } } });
  t.after(w.cleanup);
  const hangFile = join(w.dirs.agent, 'atlas_billing_1.1_m1.hang');
  w.watchMerges(false);
  for (let i = 0; !existsSync(hangFile); i += 1) {
    if (i > 60) throw new Error('the merge review never started');
    await roundWithin(w);
  }
  const [held] = merging(w);
  const tip = w.integrationHead();
  await w.restart({ crash: true });
  w.watchMerges(true);
  assert.equal(w.integrationHead(), tip, 'the dead job pushed nothing');
  await finish(w);
  assert.equal(w.state.get('merges', held.attempt).life.state, 'merged');
  assert.equal(w.state.get('attempts', held.attempt).life.state, 'done', 'the lost review counted no failure');
  const reviews = readFileSync(join(w.dirs.agent, 'runs'), 'utf8').split('\n').filter((line) => line.startsWith('atlas/billing/1.1/m'));
  assert.deepEqual(reviews, ['atlas/billing/1.1/m1 review', 'atlas/billing/1.1/m1.2 review']);
});

test('a retry the project forbids in its work.yaml is refused and logged; one it allows goes through (5.4)', async (t) => {
  // billing 1.1 fails three times and stops; guard.forbid refuses a retry of the invoices task (1.2) only
  const plan = Object.fromEntries([1, 2, 3].map((n) => [`billing/1.1 work ${n}`, { tick: false }]));
  const w = world({ small: true, plan, forbid: ['retry invoices'] });
  t.after(w.cleanup);
  assert.equal((await w.ctl(['hold', '--item', 'atlas/billing/1.2'], 'maya')).code, 0);
  await w.until(() => attemptsOf(w, 'atlas/billing/1.1').filter((a) => a.life.state === 'failed').length === 3);
  const refused = await w.ctl(['retry', '--item', 'atlas/billing/1.2'], 'maya');
  assert.deepEqual([refused.code, refused.out.trim()], [1, 'refused: the project forbids it: retry invoices']);
  assert.equal(w.state.get('controls', 'atlas/billing/1.2').kind, 'hold', 'the item stays held');
  assert.equal((await w.ctl(['retry', '--item', 'atlas/billing/1.1'], 'maya')).code, 0, 'a retry the rule does not name goes through');
  const log = await w.ctl(['log'], 'sam');
  assert.match(log.out, /maya retry --item atlas\/billing\/1\.2: refused, the project forbids it: retry invoices/);
});

// ---------------------------------------------------------------- the commands, for real

test('runline work coordinator --project and runline work machine run for real: an attempt is placed, run over ssh and done', async (t) => {
  const w = world({ small: true });
  t.after(w.cleanup);
  // the machine has its own folder and fleet.yaml; its ssh is a script that runs the key's forced command only
  const machineRoot = join(w.top, 'laptop');
  const bin = join(w.top, 'bin');
  mkdirSync(join(machineRoot, '.runline'), { recursive: true });
  mkdirSync(bin);
  copyFileSync(join(w.root, '.runline/fleet.yaml'), join(machineRoot, '.runline/fleet.yaml'));
  writeFileSync(join(bin, 'ssh'), `#!/bin/sh\n# whatever is asked ("$@"), the forced command of the key runs\ncd "${w.root}" && exec "${process.execPath}" "${join(import.meta.dirname, '../../bin/runline.js')}" work sync --machine alpha\n`);
  chmodSync(join(bin, 'ssh'), 0o755);
  const before = { PATH: process.env.PATH, E2E_PLAN: process.env.E2E_PLAN, E2E_DIR: process.env.E2E_DIR };
  Object.assign(process.env, { PATH: `${bin}:${process.env.PATH}`, E2E_PLAN: w.env.E2E_PLAN, E2E_DIR: w.env.E2E_DIR });
  t.after(() => Object.assign(process.env, before));

  const said = [];
  const io = (cwd) => ({ print: (line) => said.push(line), complain: (line) => said.push(line), cwd, hostname: 'alpha' });
  const coordinator = workMain(['coordinator', '--root', w.root, '--project', w.root], io(w.root));
  const machine = workMain(['machine', '--root', machineRoot, '--machine', 'alpha', '--coordinator', 'alpha'], io(machineRoot));
  const state = openState(join(w.root, STATE_FILE));
  t.after(() => state.close());
  // both processes are stopped whatever happens, within a bound, before the folder is removed
  const stop = async () => {
    process.emit('SIGINT');
    let timer;
    const late = new Promise((resolve) => {
      timer = setTimeout(() => resolve('did not stop within 20 s'), 20_000);
    });
    try {
      return await Promise.race([Promise.all([coordinator, machine]), late]);
    } finally {
      clearTimeout(timer);
    }
  };
  let codes;
  try {
    const end = Date.now() + 120_000;
    while (state.get('attempts', 'atlas/billing/1.1/a1')?.life.state !== 'done') {
      if (Date.now() > end) throw new Error(`no attempt done in two minutes:\n${said.join('')}`);
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  } finally {
    codes = await stop();
  }
  assert.deepEqual(codes, [0, 0]);
  assert.match(said.join(''), /coordinator of 1 project\(s\) on alpha/);
  assert.match(said.join(''), /machine alpha, reaching the coordinator at alpha/);
  assert.ok(existsSync(join(machineRoot, 'atlas/.git')), 'the machine keeps its clone at <root>/<project>');
  assert.ok(gitSync(w.repo.remote, 'rev-parse', 'refs/heads/run/billing/1.1/a1'), 'the attempt pushed its branch');
});

// ---------------------------------------------------------------- the fix loop (runline-runners, group 3)

/** The attempts of an item as kind, state and cause, in order; and the fix that followed a found-wanting attempt. */
const story = (w, item) => attemptsOf(w, item).map((a) => [a.kind, a.life.state, a.life.reason?.kind ?? a.spec?.found?.cause ?? null]);
const fixAfter = (w, wanting) => attemptsOf(w, wanting.item).find((a) => a.kind === 'fix' && a.n > wanting.n);

test('red owned tests: the fix starts from the pushed head with the command and its output, no failure counts, and the item merges', async (t) => {
  const w = world({ small: true, plan: { 'billing/1.1 work 1': { red: true } } });
  t.after(w.cleanup);
  await finish(w);
  const a1 = w.state.get('attempts', 'atlas/billing/1.1/a1');
  assert.deepEqual([a1.life.state, a1.life.reason.kind, a1.life.reason.command], ['failed', 'tests-red', 'sh test.sh db']);
  assert.equal(a1.life.head, gitSync(w.repo.remote, 'rev-parse', 'refs/heads/run/billing/1.1/a1'), 'the failed attempt keeps its pushed commit');
  const fix = fixAfter(w, a1);
  assert.deepEqual([fix.from, fix.spec.found.cause, fix.spec.found.command], [a1.life.head, 'tests', 'sh test.sh db']);
  assert.match(fix.spec.found.output, /RED is refused/);
  assert.deepEqual(story(w, 'atlas/billing/1.1'), [['work', 'failed', 'tests-red'], ['fix', 'done', 'tests'], ['review', 'reviewed', null]]);
  assert.equal(w.state.list('merges', (m) => m.item === 'atlas/billing/1.1' && m.life.state === 'merged')[0].attempt, fix.id);
  const report = reportOf(recordOf(w.state));
  assert.deepEqual(report.fixes, [{ cause: 'tests', count: 1 }], 'the report counts the round by its cause');
  assert.deepEqual(report.unbalanced, [], 'the waits still add up to each item\'s time');
  assert.ok(report.items.find((one) => one.item === 'atlas/billing/1.1').causes.fix > 0, 'the fix\'s time is the agents fixing');
});

test('a red named check: the task tagged [check: lint] is fixed from its head with the check\'s command, and merges', async (t) => {
  const w = world({ small: true, check: '1.1', plan: { 'billing/1.1 work 1': { lint: true } } });
  t.after(w.cleanup);
  await finish(w);
  const a1 = w.state.get('attempts', 'atlas/billing/1.1/a1');
  assert.deepEqual([a1.life.reason.kind, a1.life.reason.name, a1.life.reason.command], ['named-check-red', 'lint', 'sh test.sh lint']);
  const fix = fixAfter(w, a1);
  assert.deepEqual([fix.from, fix.spec.found.cause, fix.spec.found.command], [a1.life.head, 'check', 'sh test.sh lint']);
  assert.match(fix.spec.found.output, /LINT is refused/);
  assert.deepEqual(fix.spec.checks, [{ name: 'lint', command: 'sh test.sh lint' }], 'the fix runs the check again');
  assert.equal(attemptsOf(w, 'atlas/billing/1.2')[0].spec.checks.length, 0, 'an untagged task runs no named check');
  assert.equal(w.state.list('attempts', (a) => a.life.state === 'failed' && a.life.reason.kind !== 'named-check-red').length, 0);
});

test('review findings: a fix from the reviewed head, told the findings, reviewed again, and merged', async (t) => {
  const w = world({ small: true, plan: { 'billing/1.1 review 1': { findings: ['the accounts table has no key'] } } });
  t.after(w.cleanup);
  await finish(w);
  assert.deepEqual(story(w, 'atlas/billing/1.1'), [['work', 'done', null], ['review', 'reviewed', null], ['fix', 'done', 'review'], ['review', 'reviewed', null]]);
  const [work, , fix] = attemptsOf(w, 'atlas/billing/1.1');
  assert.deepEqual([fix.from, fix.spec.found], [work.life.head, { cause: 'review', findings: ['the accounts table has no key'] }]);
  assert.equal(w.state.list('merges', (m) => m.item === 'atlas/billing/1.1' && m.life.state === 'merged')[0].attempt, fix.id);
});

test('a merge conflict that is not only ticks: the fix merges the integration head in from the work\'s own head, and both items merge', async (t) => {
  const plan = { 'billing/1.1 work 1': { note: true }, 'billing/2.1 work 1': { note: true } };
  const w = world({ search: false, plan });
  t.after(w.cleanup);
  const items = ITEMS.filter((id) => id.includes('/billing/'));
  await w.until(released(w, items), { each: () => approveAll(w) });
  assertMergedOnce(w, items);
  assertRanOnce(w);
  const [conflicted] = w.state.list('attempts', (a) => a.life.state === 'failed' && a.life.reason.kind === 'conflict');
  assert.ok(conflicted, 'one of the two met the other\'s NOTES.md at its merge');
  assert.deepEqual(conflicted.life.reason.files, ['NOTES.md']);
  assert.ok(conflicted.life.head, 'it keeps its head');
  const fix = fixAfter(w, conflicted);
  assert.deepEqual([fix.from, fix.spec.found.cause, fix.spec.found.onto], [conflicted.life.head, 'conflict', conflicted.life.reason.onto]);
  const merge = w.state.list('merges', (m) => m.item === conflicted.item && m.life.state === 'merged')[0];
  assert.equal(merge.attempt, fix.id, `the fix is what merged: ${JSON.stringify(attemptsOf(w, conflicted.item).map((a) => [a.id, a.kind, a.from.slice(0, 7), a.life]))}`);
  assert.equal(gitSync(w.repo.remote, 'merge-base', '--is-ancestor', fix.spec.found.onto, w.state.get('attempts', fix.id).life.head), '', 'the fix holds the head it was told');
  assert.deepEqual(w.violations, []);
});

// ---------------------------------------------------------------- runners and accounts (runline-runners 2.2, 2.4)

test('two runners: a task tagged [agent: quick] runs codex\'s line on alpha only, under team; the others claude\'s; each review on the other runner', async (t) => {
  const w = world({ small: true, runners: ['1.2'] });
  t.after(w.cleanup);
  await finish(w);
  const ran = readFileSync(join(w.dirs.agent, 'argv'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
  const lineOf = (attempt) => ran.filter((r) => r.attempt === attempt).map((r) => r.argv.join(' '));
  const CODEX = 'codex exec --json --model gpt-5-codex -c model_reasoning_effort=low {text}';
  const CLAUDE = 'claude -p {text} --model opus --effort high --output-format stream-json --verbose';
  for (const item of SMALL) {
    for (const a of attemptsOf(w, item)) {
      const runner = a.kind === 'review' ? (item.endsWith('1.2') ? 'claude' : 'codex') : (item.endsWith('1.2') ? 'codex' : 'claude');
      assert.deepEqual([a.id, a.spec.agent.runner, lineOf(a.id)], [a.id, runner, [runner === 'codex' ? CODEX : CLAUDE]], 'the machine ran the line of the order');
      assert.equal(a.spec.account, runner === 'codex' ? 'team' : 'main', `${a.id}: the machine's account of its runner`);
      if (runner === 'codex') assert.equal(a.machine, 'alpha', `${a.id}: only alpha holds an account of codex`);
    }
  }
  assert.ok(attemptsOf(w, 'atlas/billing/1.2').some((a) => a.kind === 'work'));
});

test('review fallback: no machine holds an account of codex, so the review of claude\'s work runs on careful, and check, ctl status and the report say reviews are not cross-runner and why', async (t) => {
  const w = world({ small: true, runners: [] });
  t.after(w.cleanup);
  const fleet = join(w.root, '.runline/fleet.yaml');
  writeFileSync(fleet, readFileSync(fleet, 'utf8').replace('account: [main, team]', 'account: main'));
  await finish(w);
  for (const item of SMALL) {
    assert.deepEqual(attemptsOf(w, item).filter((a) => a.kind === 'review').map((a) => [a.spec.agent.name, a.spec.agent.runner, a.life.state]), [['careful', 'claude', 'reviewed']], `${item}: reviewed on the runner that can be placed`);
  }
  const ran = readFileSync(join(w.dirs.agent, 'argv'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
  assert.deepEqual(ran.filter((r) => r.argv[0] !== 'claude').map((r) => r.attempt), [], 'nothing ran on codex, the merge reviews included');
  const NOTE = 'reviews are not cross-runner: no machine of the fleet holds an account of codex, so the work of claude agents is reviewed by careful (claude)';
  const checked = [];
  assert.equal(await workMain(['check', '--root', w.root], { print: (text) => checked.push(text), complain: (text) => checked.push(text), cwd: w.root, hostname: 'alpha' }), 0, checked.join(''));
  assert.ok(checked.join('').includes(`atlas: ${NOTE}`), checked.join(''));
  const status = await w.ctl(['status'], 'sam');
  assert.ok(status.out.includes(`reviews: atlas: ${NOTE}`), status.out);
  assert.ok(reportLines(reportOf(recordOf(w.state))).includes(`reviews: atlas: ${NOTE}`));
});

test('a Codex attempt that ends with "try again at h:mm" is requeued with no failure, alpha starts no codex item until then, and the item merges after', async (t) => {
  const w = world({ small: true, runners: ['1.1'] });
  t.after(w.cleanup);
  // two minutes on the world's clock, read as the machine reads it: its own time of day
  const reset = new Date(w.clock.now() + 120_000);
  reset.setSeconds(0, 0);
  const hours = reset.getHours();
  const said = `${hours % 12 || 12}:${String(reset.getMinutes()).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`;
  writeFileSync(join(w.dirs.agent, 'limit-codex'), `${JSON.stringify({ type: 'error', message: `You've hit your usage limit. Upgrade to Pro or try again at ${said}.` })}\n`);
  await finish(w);
  const [first, ...rest] = attemptsOf(w, 'atlas/billing/1.1');
  assert.deepEqual([first.kind, first.life.state, first.life.why, first.spec.account], ['work', 'requeued', 'usage', 'team']);
  assert.deepEqual(attemptsOf(w, 'atlas/billing/1.1').filter((a) => a.life.state === 'failed'), [], 'no failure counts');
  const next = rest.find((a) => a.kind === 'work');
  assert.ok(next.orderedAt >= reset.getTime(), `no codex item starts before ${said}: the next one was ordered ${next.orderedAt - reset.getTime()} ms after`);
  assert.deepEqual(w.state.list('usage').filter((u) => u.limit).map((u) => [u.account, u.limit.resetAt]), [['team', reset.getTime()]]);
});

// ---------------------------------------------------------------- runline work local (7.1)

const LOCAL_FLEET = `version: 1
coordinator: laptop
accounts:
  main: subscription
machines:
  laptop:
    local: true
    account: main
    slots: 2
`;

/** A folder of links to every program of the PATH but ssh, scp and sftp, made the whole PATH while the test runs. */
function pathWithoutSsh(t, top) {
  const bin = join(top, 'bin-no-ssh');
  mkdirSync(bin, { recursive: true });
  // by name, not existsSync: a link to a program that is not there (a dangling one of /bin) would be made twice
  const made = new Set();
  for (const dir of process.env.PATH.split(':')) {
    let names = [];
    try {
      names = readdirSync(dir);
    } catch {}
    for (const name of names) {
      if (/^(?:ssh|scp|sftp|slogin)/.test(name) || made.has(name)) continue;
      made.add(name);
      symlinkSync(join(dir, name), join(bin, name));
    }
  }
  const before = process.env.PATH;
  process.env.PATH = bin;
  t.after(() => {
    process.env.PATH = before;
  });
  assert.equal(existsSync(join(bin, 'ssh')), false);
  return bin;
}

async function local(w, { env = {}, signal, args = [] } = {}) {
  const out = [];
  const code = await runLocal(args, { print: (text) => out.push(text), complain: (text) => out.push(text), cwd: w.root, env: { ...w.env, PATH: process.env.PATH, ...env }, signal });
  return { code, out: out.join('') };
}

test('7.1: runline work local runs the coordinator and laptop in one process with no ssh on the path: the tasks merge, go live stage after stage, and a restart after maya approves takes production', async (t) => {
  const w = world({ small: true });
  t.after(() => rmSync(localFolder(w.root), { recursive: true, force: true }));
  t.after(w.cleanup);
  writeFileSync(join(w.root, '.runline/fleet.yaml'), LOCAL_FLEET);
  pathWithoutSsh(t, w.top);
  const first = await local(w);
  assert.equal(first.code, 0, first.out);
  const items = ['atlas/billing/1.1', 'atlas/billing/1.2'];
  assert.deepEqual(w.mergesOnBranch().map((m) => m.item).toSorted(), items, first.out);
  const head = w.integrationHead();
  assert.deepEqual(w.deploys().filter((d) => d.commit === head).map((d) => d.stage), ['development', 'staging'], 'the head went through the stages without a person');
  assert.equal(w.runsOf('production').at(-1).life.state, 'awaiting-approval');
  // what a newcomer reads as it goes, then at the end
  assert.match(first.out, /^runline work local: the coordinator and laptop in this process, 2 agents at once; attempts run in /m);
  assert.match(first.out, /^started +atlas\/billing\/1\.1 work on laptop$/m);
  assert.match(first.out, /^merged +atlas\/billing\/1\.2 as [0-9a-f]{12}$/m);
  assert.match(first.out, new RegExp(`^live +${head.slice(0, 12)} in staging$`, 'm'));
  assert.match(first.out, new RegExp(`^waits +production waits for maya to approve ${head.slice(0, 12)}$`, 'm'));
  assert.match(first.out, /\nNothing more moves without a person:\n/);
  assert.match(first.out, new RegExp(`runline work ctl approve --project atlas --stage production --commit ${head}\\n`));
  assert.match(first.out, /^2 tasks merged in /m, 'the report ends it');
  assert.equal(w.state.list('attempts').filter((a) => a.machine !== 'laptop').length, 0);

  // maya approves through her key while nothing runs: the request waits for the next start
  const asked = await runCtl(['--as', 'maya'], { cwd: w.root, env: { SSH_ORIGINAL_COMMAND: `runline work ctl approve --project atlas --stage production --commit ${head}` }, print: () => {}, complain: () => {}, timeoutMs: 50 });
  assert.equal(asked, 1, 'not answered yet: no coordinator runs');
  const again = await local(w);
  assert.equal(again.code, 0, again.out);
  assert.deepEqual(w.deploys().filter((d) => d.stage === 'production').map((d) => d.commit), [head]);
  assert.match(again.out, new RegExp(`^live +${head.slice(0, 12)} in production$`, 'm'));
  assert.doesNotMatch(again.out, /^started /m, 'nothing ran twice');
});

test('local --as maya: an approval typed at this keyboard counts as maya, said so, at the next start; a person not in people is refused; ctl answers at once', async (t) => {
  const w = world({ small: true });
  t.after(() => rmSync(localFolder(w.root), { recursive: true, force: true }));
  t.after(w.cleanup);
  writeFileSync(join(w.root, '.runline/fleet.yaml'), LOCAL_FLEET);
  const env = { USER: 'lee' };
  const zoe = await local(w, { env, args: ['--as', 'zoe'] });
  assert.deepEqual(zoe, { code: 1, out: 'zoe is not in people of atlas (maya, sam): runline work local --as names one of them. Nothing was started.\n' });
  const first = await local(w, { env, args: ['--as', 'maya'] });
  assert.equal(first.code, 0, first.out);
  assert.match(first.out, /^runline work local: the coordinator and laptop in this process, 2 agents at once; approvals typed at this keyboard count as maya; attempts run in /m);
  const head = w.integrationHead();
  assert.equal(w.runsOf('production').at(-1).life.state, 'awaiting-approval');
  assert.match(first.out, new RegExp(`waits for maya to approve it, here:\\n +runline work ctl approve --project atlas --stage production --commit ${head}\\n`));
  const said = [];
  const started = Date.now();
  const asked = await runCtl(['approve', '--project', 'atlas', '--stage', 'production', '--commit', head], { cwd: w.root, env, print: (text) => said.push(text), complain: (text) => said.push(text) });
  assert.equal(asked, 1);
  assert.ok(Date.now() - started < 5_000, 'no 30 s wait');
  assert.match(said.join(''), /^no coordinator runs here: request #\d+ is queued and is applied at the next start/);
  const again = await local(w, { env, args: ['--as', 'maya'] });
  assert.equal(again.code, 0, again.out);
  assert.deepEqual(w.deploys().filter((d) => d.stage === 'production').map((d) => d.commit), [head]);
  assert.deepEqual(w.state.list('approvals').map((a) => [a.by, a.said, a.commit]), [['maya', 'keyboard', head]]);
  assert.equal(w.state.list('requests').at(-1).life.result, `maya approved ${head.slice(0, 12)} for production, said at the keyboard of the coordinator`);
});

test('7.1: runline work local refuses a fleet whose coordinator is another machine, and names it', async (t) => {
  const w = world({ small: true });
  t.after(w.cleanup);
  writeFileSync(join(w.root, '.runline/fleet.yaml'), LOCAL_FLEET.replace('coordinator: laptop', 'coordinator: alpha').replace('machines:\n', 'machines:\n  alpha:\n    ssh: dev@10.0.0.11\n    root: /srv/atlas\n'));
  const got = await local(w);
  assert.deepEqual(got, { code: 1, out: '.runline/fleet.yaml names alpha as coordinator, and this machine is laptop: runline work local runs the coordinator here. Write coordinator: laptop, or run runline work coordinator on alpha. Nothing was started.\n' });
  assert.equal(w.state.list('attempts').length, 0);
});

test('7.1: Ctrl-C stops the attempts of runline work local, no agent is left, and the next start converges', async (t) => {
  const w = world({ small: true, plan: { 'billing/1.1 work 1': { hang: true } } });
  t.after(() => rmSync(localFolder(w.root), { recursive: true, force: true }));
  t.after(w.cleanup);
  writeFileSync(join(w.root, '.runline/fleet.yaml'), LOCAL_FLEET.replace('slots: 2', 'slots: 1'));
  const stop = new AbortController();
  const running = local(w, { signal: stop.signal });
  const hang = join(w.dirs.agent, 'atlas_billing_1.1_a1.hang');
  for (const end = Date.now() + 30_000; !existsSync(hang); await new Promise((r) => setTimeout(r, 20))) assert.ok(Date.now() < end, 'the agent never started');
  stop.abort();
  const first = await running;
  assert.equal(first.code, 0, first.out);
  assert.match(first.out, /^stopped +atlas\/billing\/1\.1 work: stopped with runline work local, it starts again$/m);
  assert.match(first.out, /\nStopped\. /);
  assert.throws(() => process.kill(Number(readFileSync(hang, 'utf8')), 0), 'the agent is gone');
  assert.deepEqual(w.state.get('attempts', 'atlas/billing/1.1/a1').life.state, 'requeued');

  const second = await local(w);
  assert.equal(second.code, 0, second.out);
  assert.deepEqual(w.mergesOnBranch().map((m) => m.item).toSorted(), ['atlas/billing/1.1', 'atlas/billing/1.2']);
  assert.deepEqual(w.state.list('attempts').filter((a) => a.kind === 'work').map((a) => [a.id, a.life.state]).toSorted(), [
    ['atlas/billing/1.1/a1', 'requeued'], ['atlas/billing/1.1/a2', 'done'], ['atlas/billing/1.2/a1', 'done'],
  ]);
});
