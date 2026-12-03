// The stage runner (part E, tasks 5b.3 and 5b.5) against a real repository with a bare remote,
// the state in memory and fake deploy and check commands. No network, no real deploy.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStageRunner, moveStageBranch } from '../../src/work/release.js';
import { stageStatus, whereIs } from '../../src/work/core/release.js';
import { readWork } from '../../src/work/core/work-file.js';
import { fakeRepo, gitSync } from './fakes/repo.js';
import { openFakeState } from './fakes/state.js';
import { git as realGit } from '../../src/work/git.js';
import { VERBS } from '../../src/work/core/ctl-rules.js';

const T0 = Date.UTC(2026, 0, 5, 9);
const RELEASE_ENV = { PATH: process.env.PATH, DEPLOY_TOKEN: 'from-the-release-machine' };
const dev = { name: 'development', from: 'merges', deploy: { kind: 'branch' }, check: 'check dev', soakMs: 0, approve: [], rollback: null };
const staging = { name: 'staging', from: 'development', deploy: { kind: 'command', command: 'deploy staging' }, check: 'check staging', soakMs: 0, approve: [], rollback: null };
const production = { name: 'production', from: 'staging', deploy: { kind: 'command', command: 'deploy production' }, check: 'check production', soakMs: 0, approve: ['maya'], rollback: null };

/** Deploy and check commands that answer as told: `fail(command, commit)` says which end 1; `hold` keeps one pending. */
function fakeShell() {
  const calls = [];
  const rules = [];
  const held = [];
  let blocked = null; // resolves when a call waits on a hold
  const shell = (command, cwd, env) => {
    const commit = env.RUNLINE_COMMIT;
    const head = gitSync(cwd, 'rev-parse', 'HEAD');
    calls.push({ command, commit, head, env });
    const code = rules.some(([c, sha]) => c === command && (!sha || sha === commit)) ? 1 : 0;
    if (held.some(([c]) => c === command)) {
      return new Promise((resolve) => {
        held.find(([c]) => c === command).push(() => resolve({ code, output: '' }));
        blocked?.resolve();
      });
    }
    return Promise.resolve({ code, output: code ? `${command} failed\n` : `${command} ok\n` });
  };
  return {
    shell, calls,
    fail: (command, commit) => rules.push([command, commit]),
    hold: (command) => held.push([command]),
    release: (command) => {
      const at = held.findIndex(([c]) => c === command);
      const [, resolve] = held.splice(at, 1)[0];
      resolve?.();
    },
    ran: () => calls.map((call) => `${call.command} ${call.commit.slice(0, 7)}`),
    /** Resolves once a call waits on a hold: a job the test keeps pending. */
    waiting: () => {
      if (held.some((h) => h.length > 1)) return Promise.resolve();
      blocked ??= Promise.withResolvers();
      return blocked.promise.finally(() => { blocked = null; });
    },
  };
}

function setup({ stages = [dev, staging, production], state = openFakeState() } = {}) {
  const repo = fakeRepo();
  const sh = fakeShell();
  let merged = 0;
  const merge = (name) => {
    const commit = repo.commit(`atlas: ${name}`, 'integ/main');
    repo.git('push', '-q', 'origin', 'integ/main');
    merged += 1;
    state.put('merges', { project: 'atlas', item: `atlas/billing/1.${merged}`, attempt: `atlas/billing/1.${merged}/a1`, life: { state: 'merged', at: T0 + merged, commit } });
    return commit;
  };
  const runner = (more = {}) => Object.assign(createStageRunner({ clock: null, state, project: 'atlas', folder: repo.folder, env: RELEASE_ENV, stages, shell: sh.shell, ...more }), { state, sh });
  const remoteHead = (stage) => {
    try {
      return gitSync(repo.remote, 'rev-parse', `env/${stage}`);
    } catch {
      return null;
    }
  };
  const runs = () => state.list('stageRuns');
  const lifeOf = (stage, commit) => runs().filter((run) => run.stage === stage && run.commit === commit).map((run) => run.life.state);
  return { repo, sh, state, merge, runner, remoteHead, runs, lifeOf, status: () => stageStatus({ stages, runs: runs() }) };
}

/**
 * Steps until nothing changes: every job done and applied. A job a test holds is not waited for;
 * any other is waited for to its end, however slow git is on a loaded machine.
 */
async function settle(runner, now = T0 + 1000) {
  let same = 0;
  let last = '';
  for (let i = 0; i < 40 && same < 2; i += 1) {
    await runner.step(now);
    await Promise.race([runner.idle(), runner.sh.waiting()]);
    const seen = JSON.stringify(runner.state.list('stageRuns'));
    same = seen === last ? same + 1 : 0;
    last = seen;
  }
}

test('a pipeline stage: the branch is moved, and the check decides whether the commit passed', async () => {
  const s = setup({ stages: [dev] });
  const c1 = s.merge('first');
  const runner = s.runner();
  await settle(runner);
  assert.equal(s.remoteHead('development'), c1);
  assert.deepEqual(s.lifeOf('development', c1), ['passed']);
  assert.deepEqual(s.sh.ran(), [`check dev ${c1.slice(0, 7)}`], 'no deploy command: the pipeline deploys the branch');
  assert.equal(s.sh.calls[0].head, c1, 'the check runs on the commit itself');
  const failing = setup({ stages: [dev] });
  failing.sh.fail('check dev');
  const bad = failing.merge('first');
  await settle(failing.runner());
  assert.deepEqual(failing.lifeOf('development', bad), ['broken'], 'a first deployment that fails has nothing to go back to');
});

test('one commit goes through development, staging and production, with the release environment only', async () => {
  const s = setup();
  const c1 = s.merge('first');
  const runner = s.runner();
  await settle(runner);
  assert.deepEqual([s.lifeOf('development', c1), s.lifeOf('staging', c1), s.lifeOf('production', c1)], [['passed'], ['passed'], ['awaiting-approval']]);
  assert.deepEqual(s.sh.ran(), ['check dev', 'deploy staging', 'check staging'].map((c) => `${c} ${c1.slice(0, 7)}`));
  for (const call of s.sh.calls) {
    assert.deepEqual(call.env, { ...RELEASE_ENV, RUNLINE_PROJECT: 'atlas', RUNLINE_STAGE: { dev: 'development', staging: 'staging' }[call.command.split(' ')[1]], RUNLINE_COMMIT: c1 }, 'nothing of the coordinator process but what it was given');
    assert.equal(call.head, c1);
  }
  assert.equal(s.remoteHead('staging'), c1, 'the stage branch follows a command deploy too');
  // maya approves this exact commit: production is deployed
  s.state.put('approvals', { id: `atlas/production/${c1}/maya`, project: 'atlas', stage: 'production', commit: c1, verdict: 'approve', by: 'maya', at: T0 + 2000, request: 1 });
  await settle(runner, T0 + 3000);
  assert.deepEqual(s.lifeOf('production', c1), ['passed']);
  assert.equal(s.remoteHead('production'), c1);
  const events = s.state.list('events').filter((e) => e.stage === 'production').map((e) => [e.state, e.by ?? null]);
  assert.deepEqual(events, [['awaiting-approval', null], ['deploying', 'maya'], ['checking', null], ['passed', null]]);
});

test('three merges during one development deployment: one more deployment follows, of the newest', async () => {
  const s = setup({ stages: [{ ...dev, deploy: { kind: 'command', command: 'deploy dev' } }] });
  s.sh.hold('deploy dev');
  const c1 = s.merge('first');
  const runner = s.runner();
  await runner.step(T0 + 10);
  const [, , c4] = [s.merge('second'), s.merge('third'), s.merge('fourth')];
  await runner.step(T0 + 20);
  await runner.step(T0 + 30);
  assert.deepEqual(s.runs().map((run) => run.commit), [c1], 'one deployment at a time per stage');
  s.sh.release('deploy dev');
  await settle(runner);
  assert.deepEqual(s.runs().map((run) => [run.commit, run.life.state]), [[c1, 'passed'], [c4, 'passed']]);
});

test('a failed check goes back to the last passed commit, says which items lie between, and stops promotions', async () => {
  const s = setup({ stages: [dev, staging, { ...production, approve: [] }] });
  const c1 = s.merge('first');
  const runner = s.runner();
  await settle(runner);
  const c2 = s.merge('second');
  const c3 = s.merge('third');
  s.sh.fail('check staging', c3);
  await settle(runner, T0 + 5000);
  assert.deepEqual(s.lifeOf('staging', c3), ['rolled-back']);
  assert.ok(!s.runs().some((run) => run.stage === 'production' && run.commit === c3), 'never promoted');
  assert.deepEqual(s.sh.ran().filter((line) => line.includes('staging')).slice(-4), [`deploy staging ${c3.slice(0, 7)}`, `check staging ${c3.slice(0, 7)}`, `deploy staging ${c1.slice(0, 7)}`, `check staging ${c1.slice(0, 7)}`]);
  assert.equal(s.remoteHead('staging'), c1, 'the recorded way back moves the stage branch back');
  const back = s.state.list('events').find((e) => e.stage === 'staging' && e.state === 'rolling-back');
  assert.deepEqual([back.to, back.items], [c1, ['atlas/billing/1.2', 'atlas/billing/1.3']]);
  assert.ok(c2);
  assert.deepEqual(s.status().find((one) => one.stage === 'staging'), { stage: 'staging', live: c1, passed: c1, state: 'stopped', failed: c3 });
  // the fix merges and passes: staging is open again
  const c4 = s.merge('fix');
  await settle(runner, T0 + 9000);
  assert.deepEqual(s.lifeOf('staging', c4), ['passed']);
  assert.equal(s.status().find((one) => one.stage === 'staging').state, 'open');
  assert.deepEqual(s.lifeOf('production', c4), ['passed'], 'promotions through staging resume');
});

test('a failed way back marks the stage broken, and nothing else is deployed to it', async () => {
  const s = setup({ stages: [dev, staging] });
  const c1 = s.merge('first');
  const runner = s.runner();
  await settle(runner);
  const c2 = s.merge('second');
  s.sh.fail('check staging', c2);
  s.sh.fail('deploy staging', c1);
  await settle(runner, T0 + 5000);
  assert.deepEqual(s.lifeOf('staging', c2), ['broken']);
  const deploysBefore = s.sh.ran().length;
  s.merge('third');
  await settle(runner, T0 + 9000);
  assert.ok(!s.sh.ran().slice(deploysBefore).some((line) => line.startsWith('deploy staging')), 'nothing deployed to a broken stage');
  assert.equal(s.status().find((one) => one.stage === 'staging').state, 'broken');
});

test('soak: the check runs again until the soak time passed; a check failing in the soak fails the commit', async () => {
  const s = setup({ stages: [dev, { ...staging, soakMs: 600_000 }, production] });
  const c1 = s.merge('first');
  const runner = s.runner();
  await settle(runner, T0);
  assert.deepEqual(s.lifeOf('staging', c1), ['soaking']);
  await settle(runner, T0 + 60_000);
  assert.deepEqual(s.lifeOf('staging', c1), ['soaking']);
  await settle(runner, T0 + 600_000);
  assert.deepEqual(s.lifeOf('staging', c1), ['passed']);
  assert.equal(s.sh.ran().filter((line) => line.startsWith('check staging')).length, 3);
  const c2 = s.merge('second');
  await settle(runner, T0 + 700_000);
  s.sh.fail('check staging', c2);
  await settle(runner, T0 + 760_000);
  assert.deepEqual(s.lifeOf('staging', c2), ['rolled-back']);
  assert.ok(!s.runs().some((run) => run.stage === 'production' && run.commit === c2));
  const failed = s.state.list('events').find((e) => e.stage === 'staging' && e.commit === c2 && e.state === 'failed');
  assert.equal(failed.cause, 'the check failed during the soak');
});

test('a refusal fails the commit for the stage without deploying anything, and nothing goes back', async () => {
  const s = setup();
  const c1 = s.merge('first');
  const runner = s.runner();
  await settle(runner);
  s.state.put('approvals', { id: `atlas/production/${c1}/maya`, project: 'atlas', stage: 'production', commit: c1, verdict: 'refuse', by: 'maya', at: T0 + 2000, request: 1 });
  const before = s.sh.calls.length;
  await settle(runner, T0 + 3000);
  assert.deepEqual(s.lifeOf('production', c1), ['rolled-back']);
  assert.equal(s.sh.calls.length, before, 'no command ran');
  assert.deepEqual(s.state.list('events').filter((e) => e.stage === 'production').map((e) => [e.state, e.by ?? null]), [['awaiting-approval', null], ['failed', 'maya'], ['rolling-back', null], ['rolled-back', null]]);
});

test('after a crash at any point the runner converges: a phase in flight starts again, twice changes nothing', async () => {
  const state = openFakeState();
  const s = setup({ stages: [dev, staging], state });
  s.sh.hold('deploy staging');
  const c1 = s.merge('first');
  const first = s.runner();
  await settle(first);
  assert.deepEqual(s.lifeOf('staging', c1), ['deploying']);
  // the coordinator dies with the deploy in flight; a new runner on the same state
  const second = s.runner();
  s.sh.release('deploy staging');
  await settle(second);
  assert.deepEqual(s.lifeOf('staging', c1), ['passed']);
  const rows = JSON.stringify([state.list('stageRuns'), state.list('events')]);
  await settle(second, T0 + 2000);
  await settle(s.runner(), T0 + 3000);
  assert.equal(JSON.stringify([state.list('stageRuns'), state.list('events')]), rows);
});

test('no release section: nothing is deployed', async () => {
  const { work } = readWork('version: 1\nproject: atlas\nintegration: integ/main\nrun: [billing]\ntests: { full: npm test }\n');
  assert.equal(work.release, null);
  const s = setup({ stages: [] });
  s.merge('first');
  await settle(s.runner());
  assert.deepEqual([s.runs(), s.sh.calls, s.remoteHead('development')], [[], [], null]);
});

test('stage branches move forward only, except by the recorded way back', async () => {
  const repo = fakeRepo();
  const c1 = repo.commit('one', 'integ/main');
  const c2 = repo.commit('two', 'integ/main');
  repo.git('push', '-q', 'origin', 'integ/main');
  const head = () => gitSync(repo.remote, 'rev-parse', 'env/staging');
  assert.deepEqual(await moveStageBranch({ folder: repo.folder, stage: 'staging', commit: c2, back: false }), { moved: true, why: 'moved forward' });
  assert.deepEqual(await moveStageBranch({ folder: repo.folder, stage: 'staging', commit: c2, back: false }), { moved: false, why: 'already there' });
  const refused = await moveStageBranch({ folder: repo.folder, stage: 'staging', commit: c1, back: false });
  assert.equal(refused.moved, false);
  assert.match(refused.why, /^not forward: /);
  assert.equal(head(), c2);
  assert.deepEqual(await moveStageBranch({ folder: repo.folder, stage: 'staging', commit: c1, back: true }), { moved: true, why: 'moved back' });
  assert.equal(head(), c1);
});

test('the release record: each commit and stage has its times, its verdicts and who gave them; where is my task', async () => {
  const s = setup({ stages: [dev, staging, production] });
  const c1 = s.merge('first');
  const runner = s.runner();
  await settle(runner, T0 + 1000);
  s.state.put('approvals', { id: `atlas/production/${c1}/maya`, project: 'atlas', stage: 'production', commit: c1, verdict: 'approve', by: 'maya', at: T0 + 1500, request: 3 });
  await settle(runner, T0 + 2000);
  const c2 = s.merge('second');
  s.sh.fail('check staging', c2);
  await settle(runner, T0 + 3000);
  const record = s.state.list('events').filter((e) => e.item === null).map((e) => [e.stage, e.commit === c1 ? 'c1' : 'c2', e.state, e.at - T0, e.by ?? null]);
  assert.deepEqual(record, [
    ['development', 'c1', 'deploying', 1000, null], ['development', 'c1', 'checking', 1000, null], ['development', 'c1', 'passed', 1000, null],
    ['staging', 'c1', 'deploying', 1000, null], ['staging', 'c1', 'checking', 1000, null], ['staging', 'c1', 'passed', 1000, null],
    ['production', 'c1', 'awaiting-approval', 1000, null],
    ['production', 'c1', 'deploying', 2000, 'maya'], ['production', 'c1', 'checking', 2000, null], ['production', 'c1', 'passed', 2000, null],
    ['development', 'c2', 'deploying', 3000, null], ['development', 'c2', 'checking', 3000, null], ['development', 'c2', 'passed', 3000, null],
    ['staging', 'c2', 'deploying', 3000, null], ['staging', 'c2', 'checking', 3000, null], ['staging', 'c2', 'failed', 3000, null],
    ['staging', 'c2', 'rolling-back', 3000, null], ['staging', 'c2', 'rolled-back', 3000, null],
  ]);
  const contains = (ancestor, commit) => {
    try {
      gitSync(s.repo.folder, 'merge-base', '--is-ancestor', ancestor, commit);
      return true;
    } catch {
      return false;
    }
  };
  const runs = s.runs();
  assert.deepEqual(whereIs({ mergeCommit: c1, stages: [dev, staging, production], runs, contains }), { stage: 'production', since: T0 + 2000 });
  assert.deepEqual(whereIs({ mergeCommit: c2, stages: [dev, staging, production], runs, contains }), { stage: 'development', since: T0 + 3000 });
  // the stage branches: forward to each commit deployed, and staging back to c1 by its recorded way back only
  assert.deepEqual([s.remoteHead('development'), s.remoteHead('staging'), s.remoteHead('production')], [c2, c1, c1]);
});

test('production offers the newest commit staging passed; an approval of an older one deploys that one, then the newest is offered', async () => {
  const s = setup();
  const runner = s.runner();
  const c1 = s.merge('first');
  await settle(runner);
  assert.deepEqual(s.lifeOf('production', c1), ['awaiting-approval']);
  const c2 = s.merge('second');
  await settle(runner, T0 + 2000);
  assert.deepEqual([s.lifeOf('staging', c2), s.lifeOf('production', c1), s.lifeOf('production', c2)], [['passed'], [], ['awaiting-approval']], 'the run that awaited c1 now offers c2');
  assert.equal(s.runs().filter((run) => run.stage === 'production').length, 1, 'one run, its offer moved');
  // maya approves c1, older than the offer and newer than what is live (nothing): c1 is deployed
  s.state.put('approvals', { id: `atlas/production/${c1}/maya`, project: 'atlas', stage: 'production', commit: c1, verdict: 'approve', by: 'maya', at: T0 + 2500, request: 1 });
  await settle(runner, T0 + 3000);
  assert.deepEqual([s.lifeOf('production', c1), s.lifeOf('production', c2)], [['passed'], ['awaiting-approval']]);
  assert.equal(s.remoteHead('production'), c1);
  s.state.put('approvals', { id: `atlas/production/${c2}/maya`, project: 'atlas', stage: 'production', commit: c2, verdict: 'approve', by: 'maya', at: T0 + 3500, request: 2 });
  await settle(runner, T0 + 4000);
  assert.deepEqual(s.lifeOf('production', c2), ['passed']);
  const events = s.state.list('events').filter((e) => e.stage === 'production').map((e) => [e.state, e.commit.slice(0, 7), e.by ?? null]);
  assert.deepEqual(events, [
    ['awaiting-approval', c1.slice(0, 7), null], ['awaiting-approval', c2.slice(0, 7), null],
    ['deploying', c1.slice(0, 7), 'maya'], ['checking', c1.slice(0, 7), null], ['passed', c1.slice(0, 7), null],
    ['awaiting-approval', c2.slice(0, 7), null], ['deploying', c2.slice(0, 7), 'maya'], ['checking', c2.slice(0, 7), null], ['passed', c2.slice(0, 7), null],
  ]);
});

/** A git that answers as the real one, except the subcommands `down` names, which fail as an unreachable remote does. */
function flakyGit(down) {
  return async (cwd, args, options) => (down.has(args[0]) ? { code: 128, out: '', err: 'fatal: unable to access the remote: Could not resolve host' } : realGit(cwd, args, options));
}

test('a remote that does not answer for a moment keeps the phase and tries again; it never rolls back nor fails the run', async () => {
  const s = setup({ stages: [{ ...staging, from: 'merges' }] });
  const down = new Set();
  const runner = s.runner({ git: flakyGit(down) });
  const c1 = s.merge('first');
  await settle(runner);
  const c2 = s.merge('second');
  down.add('ls-remote');
  await settle(runner, T0 + 2000);
  assert.deepEqual(s.lifeOf('staging', c2), ['deploying'], 'the deploy command ended 0: the run waits for the remote, it does not fail');
  assert.deepEqual(s.sh.ran(), [`deploy staging ${c1.slice(0, 7)}`, `check staging ${c1.slice(0, 7)}`, `deploy staging ${c2.slice(0, 7)}`], `${c1.slice(0, 7)} is not deployed again`);
  const shown = s.status()[0];
  assert.equal(shown.state, 'busy');
  assert.match(shown.waiting, /could not run: env\/staging was not moved: the remote was not read: fatal: unable to access the remote/);
  const view = { now: T0 + 2000, projects: [{ project: 'atlas', people: [], stages: [{ ...staging, from: 'merges' }], forbids: [] }], items: [], controls: [], machines: [], stageRuns: s.runs(), approvals: [], log: [] };
  assert.match(VERBS.status.decide({ seq: 1, caller: { kind: 'person', name: 'maya' }, verb: 'status', args: {} }, view).result, /waiting: atlas staging run 2, could not run: env\/staging was not moved/);
  // the remote answers again: once the wait is over, the branch moves and the check runs; the deploy command is not run twice
  down.delete('ls-remote');
  await settle(runner, T0 + 2000 + 60_000);
  assert.deepEqual(s.lifeOf('staging', c2), ['passed']);
  assert.equal(s.remoteHead('staging'), c2);
  assert.deepEqual(s.sh.ran().slice(2), [`deploy staging ${c2.slice(0, 7)}`, `check staging ${c2.slice(0, 7)}`]);
  assert.equal(s.status()[0].waiting, undefined);
});

test('a loop woken at once by every ring still waits out the backoff before it tries the remote again', async () => {
  const s = setup({ stages: [{ ...staging, from: 'merges' }] });
  const down = new Set(['ls-remote']);
  let reads = 0;
  const git = async (cwd, args, options) => {
    if (args[0] === 'ls-remote') reads += 1;
    return flakyGit(down)(cwd, args, options);
  };
  const rings = [];
  const runner = s.runner({ git, onEnd: (why) => rings.push(why) });
  s.merge('first');
  await settle(runner, T0 + 1000);
  const first = reads;
  assert.ok(first >= 1 && rings.length >= 1, 'the phase ran, could not move the branch, and rang the loop');
  const [run] = s.runs();
  assert.equal(run.retry.tries, 1);
  // the rings bring step after step before the wait is over: none of them reads the remote
  for (const now of [T0 + 1000, T0 + 1001, run.retry.next - 1]) await settle(runner, now);
  assert.equal(reads, first, 'no try before the wait is over');
  await settle(runner, run.retry.next);
  assert.ok(reads > first, 'tried again once the wait is over');
  assert.equal(s.runs()[0].retry.tries, 2);
  assert.ok(s.runs()[0].retry.next - run.retry.next >= 2 * (run.retry.next - (T0 + 1000)) - 1, 'and the next wait doubles');
});

test('a git that fails while checking is not a failed check: the check runs once git answers', async () => {
  const s = setup({ stages: [dev] });
  const down = new Set();
  const runner = s.runner({ git: flakyGit(down) });
  s.merge('first');
  await settle(runner);
  const c2 = s.merge('second');
  down.add('checkout');
  await settle(runner, T0 + 2000);
  assert.deepEqual(s.lifeOf('development', c2), ['checking']);
  assert.ok(!s.state.list('events').some((e) => e.state === 'failed'), 'nothing failed');
  assert.match(s.status()[0].waiting, /could not run: the commit could not be checked out/);
  down.delete('checkout');
  await settle(runner, T0 + 2000 + 60_000);
  assert.deepEqual(s.lifeOf('development', c2), ['passed']);
});

test('a git that fails on the way back keeps rolling back; only the project\'s command failing marks the stage broken', async () => {
  const s = setup({ stages: [{ ...staging, from: 'merges' }] });
  const down = new Set();
  const runner = s.runner({ git: flakyGit(down) });
  const c1 = s.merge('first');
  await settle(runner);
  const c2 = s.merge('second');
  s.sh.fail('check staging', c2);
  s.sh.hold('check staging');
  await settle(runner, T0 + 2000);
  down.add('ls-remote');
  s.sh.release('check staging');
  await settle(runner, T0 + 3000);
  assert.deepEqual(s.lifeOf('staging', c2), ['rolling-back']);
  down.delete('ls-remote');
  await settle(runner, T0 + 3000 + 60_000);
  assert.deepEqual(s.lifeOf('staging', c2), ['rolled-back']);
  assert.equal(s.remoteHead('staging'), c1);
});

test('a broken stage is repaired with the last good commit: the branch moves back under a lease, the commit passes and is live', async () => {
  const stage = { ...staging, from: 'merges', rollback: 'rollback staging' };
  const s = setup({ stages: [stage] });
  const runner = s.runner();
  const c1 = s.merge('first');
  await settle(runner);
  const c2 = s.merge('second');
  s.sh.fail('check staging', c2);
  s.sh.fail('rollback staging');
  await settle(runner, T0 + 2000);
  assert.equal(s.status()[0].state, 'broken');
  assert.equal(s.remoteHead('staging'), c2, 'the way back failed: the branch still holds the failed commit');
  s.state.put('approvals', { id: `atlas/staging/${c1}/maya`, project: 'atlas', stage: 'staging', commit: c1, verdict: 'repair', by: 'maya', at: T0 + 3000, request: 1 });
  const before = s.sh.calls.length;
  await settle(runner, T0 + 4000);
  assert.deepEqual(s.sh.ran().slice(before), [`deploy staging ${c1.slice(0, 7)}`, `check staging ${c1.slice(0, 7)}`]);
  assert.equal(s.remoteHead('staging'), c1, 'moved back to the repaired commit');
  const run = s.runs().at(-1);
  assert.deepEqual([run.commit, run.life.state, run.repair], [c1, 'passed', { by: 'maya' }]);
  assert.deepEqual(s.status()[0], { stage: 'staging', live: c1, passed: c1, state: 'open' });
  assert.ok(s.state.list('events').some((e) => e.commit === c1 && e.state === 'deploying' && e.cause === `repair by maya: ${c1.slice(0, 12)}`));
  // the next merge goes through as usual
  const c3 = s.merge('third');
  await settle(runner, T0 + 5000);
  assert.deepEqual(s.lifeOf('staging', c3), ['passed']);
});

test('a first deployment that fails has nothing to go back to: the stage is broken, the way back is not run', async () => {
  const s = setup({ stages: [{ ...staging, from: 'merges', rollback: 'rollback staging' }] });
  const c1 = s.merge('first');
  s.sh.fail('check staging', c1);
  await settle(s.runner());
  assert.deepEqual(s.sh.ran(), [`deploy staging ${c1.slice(0, 7)}`, `check staging ${c1.slice(0, 7)}`], 'no rollback command');
  assert.deepEqual(s.lifeOf('staging', c1), ['broken']);
  const shown = s.status()[0];
  assert.deepEqual([shown.state, shown.live], ['broken', null]);
  assert.equal(shown.why, 'nothing passed staging before: nothing to go back to, and env/staging is left where the failed run put it');
});

test('each phase job that ends rings its loop, so the step that applies it comes at once', async () => {
  const s = setup({ stages: [dev] });
  s.merge('first');
  const ended = [];
  const runner = s.runner({ onEnd: (why) => ended.push(why) });
  await runner.step(T0 + 1000);
  assert.deepEqual(ended, []);
  await runner.idle();
  assert.deepEqual(ended, ['stage']);
});
