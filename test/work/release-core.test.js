// The pure release decisions (part E, task 5b.2): what each stage does next, on snapshots.
// Every scenario of specs/work-release that the decisions alone settle is here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RELEASE_VERBS, SOAK_CHECK_EVERY_MS, releaseActions, stageStatus, wayBack, whereIs } from '../../src/work/core/release.js';
import { deepFreeze } from './contracts/harness.js';

const SHA = (c) => c.repeat(40);
const [A, B, C, D] = [SHA('a'), SHA('b'), SHA('c'), SHA('d')];
const STAGES = [
  { name: 'development', from: 'merges', deploy: { kind: 'branch' }, check: 'npm run check:dev', soakMs: 0, approve: [], rollback: null },
  { name: 'staging', from: 'development', deploy: { kind: 'command', command: 'npm run deploy:staging' }, check: 'npm run check:staging', soakMs: 600_000, approve: [], rollback: null },
  { name: 'production', from: 'staging', deploy: { kind: 'command', command: 'npm run deploy:prod' }, check: 'npm run check:prod', soakMs: 0, approve: ['maya'], rollback: null },
];
const NOW = 1_000_000;
let seqs = {};
/** Runs of one stage get seq 1, 2, ... in the order written. */
const runs = (...list) => {
  seqs = {};
  return list.map(([stage, commit, life]) => {
    seqs[stage] = (seqs[stage] ?? 0) + 1;
    return { project: 'harbour', stage, commit, seq: seqs[stage], life };
  });
};
const passed = (at = 10) => ({ state: 'passed', at });
const merged = (...commits) => commits.map((commit, i) => ({ commit, at: i + 1 }));
const view = ({ stageRuns = [], approvals = [], merges = merged(A, B), now = NOW, stages = STAGES } = {}) => deepFreeze({ project: 'harbour', stages, runs: stageRuns, approvals, merged: merges, now });
const approval = (stage, commit, verdict = 'approve', by = 'maya', at = 50) => ({ project: 'harbour', stage, commit, verdict, by, at, request: at });
const kinds = (actions) => actions.map((a) => [a.kind, a.stage, a.commit ?? a.seq]);
const status = (v, stage) => stageStatus(v).find((s) => s.stage === stage);

test('no stage, nothing to do: without a release section nothing is deployed', () => {
  assert.deepEqual(releaseActions(view({ stages: [] })), []);
  assert.deepEqual(stageStatus(view({ stages: [] })), []);
});

test('three merges during one development deployment: one more deployment follows, of the newest', () => {
  const during = view({ stageRuns: runs(['development', A, { state: 'deploying', at: 5 }]), merges: merged(A, B, C, D) });
  assert.deepEqual(releaseActions(during), [], 'one deployment at a time per stage');
  const after = view({ stageRuns: runs(['development', A, passed()]), merges: merged(A, B, C, D) });
  assert.deepEqual(kinds(releaseActions(after)).filter(([, stage]) => stage === 'development'), [['start', 'development', D]]);
});

test('newer commit in between: production can be given only what staging passed', () => {
  const v = view({
    stageRuns: runs(['development', A, passed()], ['staging', A, passed(20)], ['development', B, passed(30)], ['staging', B, { state: 'checking', at: 31 }]),
    merges: merged(A, B),
  });
  assert.deepEqual(kinds(releaseActions(v)), [['start', 'production', A]]);
  assert.equal(releaseActions(v)[0].waitsApproval, true, 'production names approvers');
});

test('a stage that waits for approval offers the newest commit the stage before passed', () => {
  const waiting = runs(['development', B, passed()], ['staging', A, passed()], ['staging', B, passed(40)], ['production', A, { state: 'awaiting-approval' }]);
  assert.deepEqual(releaseActions(view({ stageRuns: waiting })), [{ kind: 'offer', stage: 'production', seq: 1, commit: B }], 'the run moves its offer to B');
  const offered = runs(['development', B, passed()], ['staging', A, passed()], ['staging', B, passed(40)], ['production', B, { state: 'awaiting-approval' }]);
  assert.deepEqual(releaseActions(view({ stageRuns: offered })), [], 'nothing newer: it waits');
  assert.deepEqual(releaseActions(view({ stageRuns: offered, approvals: [approval('production', B)] })), [{ kind: 'approved', stage: 'production', seq: 1, by: 'maya', commit: B }]);
  assert.deepEqual(releaseActions(view({ stageRuns: waiting, approvals: [approval('production', B)] })), [{ kind: 'approved', stage: 'production', seq: 1, by: 'maya', commit: B }], 'an approval of the newest moves a run that still showed the older one');
  assert.deepEqual(releaseActions(view({ stageRuns: offered, approvals: [approval('production', B), approval('production', B, 'refuse', 'sam', 60)] })), [{ kind: 'refused', stage: 'production', seq: 1, by: 'sam', commit: B }]);
});

test('approval of an older commit: a person may approve a passed commit newer than what is live, and that one is deployed', () => {
  // production is live on A; staging passed B then C; C is offered; maya approves B
  const waiting = runs(['development', C, passed()], ['staging', A, passed()], ['staging', B, passed(30)], ['staging', C, passed(40)], ['production', A, passed(20)], ['production', C, { state: 'awaiting-approval' }]);
  assert.deepEqual(releaseActions(view({ stageRuns: waiting, merges: merged(A, B, C), approvals: [approval('production', B)] })), [{ kind: 'approved', stage: 'production', seq: 2, by: 'maya', commit: B }]);
  // not one older than what is live: an approval of A changes nothing
  assert.deepEqual(releaseActions(view({ stageRuns: waiting, merges: merged(A, B, C), approvals: [approval('production', A, 'approve', 'maya', 70)] })), []);
  // once B passed, C is offered again, by a run of its own
  const after = runs(['development', C, passed()], ['staging', A, passed()], ['staging', B, passed(30)], ['staging', C, passed(40)], ['production', A, passed(20)], ['production', B, passed(60)]);
  assert.deepEqual(releaseActions(view({ stageRuns: after, merges: merged(A, B, C), approvals: [approval('production', B)] })), [{ kind: 'start', stage: 'production', commit: C, waitsApproval: true }]);
});

test('soak: the check runs again every minute, and once more when the soak time is over', () => {
  const soaking = (at) => view({ stageRuns: runs(['development', A, passed()], ['staging', A, { state: 'soaking', at, until: NOW + 100 }]), merges: merged(A) });
  assert.deepEqual(releaseActions(soaking(NOW - 1000)), []);
  assert.deepEqual(kinds(releaseActions(soaking(NOW - SOAK_CHECK_EVERY_MS))), [['soak-check', 'staging', 1]]);
  const over = view({ stageRuns: runs(['development', A, passed()], ['staging', A, { state: 'soaking', at: NOW - 10, until: NOW }]), merges: merged(A) });
  assert.deepEqual(kinds(releaseActions(over)), [['soak-check', 'staging', 1]]);
});

test('a check that fails during the soak: the commit is failed there, goes back, and is never promoted', () => {
  const failed = runs(['development', A, passed()], ['staging', A, passed(20)], ['development', B, passed(30)], ['staging', B, { state: 'failed', at: 40, why: 'the check failed during the soak' }]);
  assert.deepEqual(releaseActions(view({ stageRuns: failed, merges: merged(A, B) })), [{ kind: 'roll-back', stage: 'staging', seq: 2, to: A }], 'production takes nothing from a stage that failed');
  assert.equal(wayBack(failed, 'staging', 2), A);
  const back = runs(['development', A, passed()], ['staging', A, passed(20)], ['production', A, passed(25)], ['development', B, passed(30)], ['staging', B, { state: 'rolled-back', at: 45, to: A }]);
  const v = view({ stageRuns: back, merges: merged(A, B) });
  assert.deepEqual(releaseActions(v), [], 'B is never promoted, and staging takes nothing it already ran');
  assert.deepEqual(status(v, 'staging'), { stage: 'staging', live: A, passed: A, state: 'stopped', failed: B });
});

test('a stopped stage promotes nothing until a later commit passes it; then promotions resume', () => {
  // staging stopped on C after it passed B; production never ran B: it waits
  const stopped = runs(['development', B, passed()], ['staging', B, passed(20)], ['production', A, passed(5)], ['development', C, passed(30)], ['staging', C, { state: 'rolled-back', at: 45, to: B }]);
  assert.deepEqual(releaseActions(view({ stageRuns: stopped, merges: merged(A, B, C) })), []);
  // the fix D merges, passes development, then staging: staging is open again and production takes D
  const fixing = [...stopped, { project: 'harbour', stage: 'development', commit: D, seq: 3, life: passed(50) }];
  assert.deepEqual(kinds(releaseActions(view({ stageRuns: fixing, merges: merged(A, B, C, D) }))), [['start', 'staging', D]]);
  const deploying = [...fixing, { project: 'harbour', stage: 'staging', commit: D, seq: 3, life: { state: 'checking', at: 55 } }];
  assert.deepEqual(releaseActions(view({ stageRuns: deploying, merges: merged(A, B, C, D) })), [], 'while the fix runs, the stopped stage still promotes nothing');
  const fixed = [...fixing, { project: 'harbour', stage: 'staging', commit: D, seq: 3, life: passed(60) }];
  assert.deepEqual(kinds(releaseActions(view({ stageRuns: fixed, merges: merged(A, B, C, D) }))), [['start', 'production', D]]);
  assert.equal(status(view({ stageRuns: fixed }), 'staging').state, 'open');
});

test('way back fails too: the stage is broken, nothing else is deployed to it, nothing goes through it', () => {
  const broken = runs(['development', A, passed()], ['development', B, { state: 'broken', at: 40, why: 'the way back failed' }], ['staging', A, passed(30)]);
  const v = view({ stageRuns: broken, merges: merged(A, B, C) });
  // C merged after it broke: development takes nothing, staging gets nothing through it; production still takes what staging passed
  assert.deepEqual(kinds(releaseActions(v)), [['start', 'production', A]]);
  assert.deepEqual(status(v, 'development'), { stage: 'development', live: null, passed: A, state: 'broken', why: 'the way back failed' });
  // a person named for it acts: a repair with a commit after it broke starts that commit again
  const acted = view({ stageRuns: broken, merges: merged(A, B, C), approvals: [approval('development', C, 'repair', 'sam', 41)] });
  assert.deepEqual(releaseActions(acted)[0], { kind: 'start', stage: 'development', commit: C, waitsApproval: false, repair: { by: 'sam' } });
  const before = view({ stageRuns: broken, merges: merged(A, B, C), approvals: [approval('development', C, 'repair', 'sam', 39)] });
  assert.deepEqual(kinds(releaseActions(before)), [['start', 'production', A]], 'a repair older than the break is not a person acting on it');
});

test('a failed first deployment has no way back: nothing passed there before', () => {
  const first = runs(['development', A, { state: 'failed', at: 5, why: 'the deploy command failed' }]);
  assert.deepEqual(releaseActions(view({ stageRuns: first })), [{ kind: 'roll-back', stage: 'development', seq: 1, to: null }]);
});

test('the status of every stage: open, busy with its run, and what is live', () => {
  const v = view({ stageRuns: runs(['development', A, passed()], ['development', B, { state: 'deploying', at: 20 }]), merges: merged(A, B) });
  assert.deepEqual(stageStatus(v), [
    { stage: 'development', live: A, passed: A, state: 'busy', run: 2 },
    { stage: 'staging', live: null, passed: null, state: 'open' },
    { stage: 'production', live: null, passed: null, state: 'open' },
  ]);
});

test('the decisions are the same on the same snapshot, and the snapshot is not changed', () => {
  const v = view({ stageRuns: runs(['development', A, passed()]), merges: merged(A, B) });
  assert.deepEqual(releaseActions(v), releaseActions(v));
});

// ctl approve and refuse (task 5b.4): by a named person, for one exact commit.
const CTL_VIEW = (stageRuns) => deepFreeze({
  now: 500, projects: [{ project: 'harbour', people: ['maya', 'sam'], stages: STAGES, forbids: [] }],
  items: [], controls: [], machines: [], stageRuns, approvals: [], log: [],
});
const ask = (verb, commit, caller = { kind: 'person', name: 'maya' }, stage = 'production') => deepFreeze({ seq: 7, at: 400, caller, verb, args: { project: 'harbour', stage, commit }, life: { state: 'pending' } });
const waitingA = runs(['development', A, passed()], ['staging', A, passed(20)], ['production', A, { state: 'awaiting-approval' }]);

test('a person the stage names approves one commit: one approval effect, for that commit, by that person', () => {
  const got = RELEASE_VERBS.approve.decide(ask('approve', A), CTL_VIEW(waitingA));
  assert.equal(got.ok, true, got.rule);
  assert.deepEqual(got.effects, [{ kind: 'approval', approval: { project: 'harbour', stage: 'production', commit: A, verdict: 'approve', by: 'maya', at: 500, request: 7 } }]);
  assert.deepEqual(RELEASE_VERBS.approve.decide(ask('approve', A), CTL_VIEW(waitingA)), got, 'the same request decides the same');
  const refused = RELEASE_VERBS.refuse.decide(ask('refuse', A), CTL_VIEW(waitingA));
  assert.equal(refused.effects[0].approval.verdict, 'refuse');
  const session = RELEASE_VERBS.approve.decide(ask('approve', A, { kind: 'session', name: 'maya' }), CTL_VIEW(waitingA));
  assert.match(session.rule, /^a session is not a named person/, 'a session never stands for an approver, whatever its user name');
});

test('an agent, a person the stage does not name, and another commit are refused with the rule', () => {
  const rule = (request) => {
    const got = RELEASE_VERBS[request.verb].decide(request, CTL_VIEW(waitingA));
    assert.equal(got.ok, false, JSON.stringify(request));
    return got.rule;
  };
  assert.match(rule(ask('approve', A, { kind: 'attempt', attempt: 'harbour/billing/1.1/a1' })), /^an attempt never approves/);
  assert.match(rule(ask('refuse', A, { kind: 'attempt', attempt: 'harbour/billing/1.1/a1' })), /^an attempt never approves/);
  assert.match(rule(ask('approve', A, { kind: 'person', name: 'sam' })), /^sam is not named to approve production/);
  assert.match(rule(ask('approve', B)), /^production offers aaaaaaaaaaaa; bbbbbbbbbbbb is not one to approve: staging never passed it/, 'skipped stage: another commit than the one staging passed');
  assert.match(rule(ask('approve', 'not-a-commit')), /^takes a full commit id/);
  assert.match(rule(ask('approve', A, undefined, 'preview')), /^harbour has no stage preview/);
  assert.match(rule({ ...ask('approve', A), args: { project: 'atlas', stage: 'production', commit: A } }), /^no project atlas/);
  assert.match(rule(ask('approve', A, undefined, 'staging')), /^staging asks no approval/);
});

test('a commit that already ran in the stage is not approved again', () => {
  const done = runs(['development', A, passed()], ['staging', A, passed(20)], ['production', A, passed(30)]);
  assert.match(RELEASE_VERBS.approve.decide(ask('approve', A), CTL_VIEW(done)).rule, /^production offers nothing now; aaaaaaaaaaaa is not one to approve: production already ran it/);
});

// Where is my task (task 5b.5): the furthest stage whose live commit holds the item, and since when.
test('where is my task: the furthest stage that holds it, and since when; a way back takes it out', () => {
  // A, then B, then C in a line: a later commit holds the earlier ones
  const order = [A, B, C, D];
  const contains = (ancestor, commit) => order.indexOf(ancestor) <= order.indexOf(commit);
  const history = runs(['development', A, passed(10)], ['development', B, passed(20)], ['staging', A, passed(30)], ['development', C, passed(40)], ['staging', C, passed(50)]);
  const where = (mergeCommit, stageRuns = history) => whereIs({ mergeCommit, stages: STAGES, runs: stageRuns, contains });
  assert.deepEqual(where(A), { stage: 'staging', since: 30 });
  assert.deepEqual(where(B), { stage: 'staging', since: 50 }, 'B reached staging with C');
  assert.deepEqual(where(C), { stage: 'staging', since: 50 });
  assert.equal(where(D), null, 'merged, live nowhere yet');
  const back = [...history, { project: 'harbour', stage: 'staging', commit: D, seq: 3, life: { state: 'rolled-back', at: 60, to: A } }];
  assert.deepEqual(where(B, back), { stage: 'development', since: 20 }, 'staging went back to A, which does not hold B');
  assert.deepEqual(where(A, back), { stage: 'staging', since: 30 }, 'A stayed live in staging the whole time');
});

test('approve takes the offered commit, or a passed one newer than what is live; any other is refused, naming the offered one', () => {
  const live = runs(['development', D, passed()], ['staging', A, passed()], ['staging', B, passed(30)], ['staging', C, passed(40)], ['production', A, passed(20)], ['production', B, { state: 'awaiting-approval' }]);
  const decide = (commit, verb = 'approve') => RELEASE_VERBS[verb].decide(ask(verb, commit), CTL_VIEW(live));
  assert.equal(decide(C).ok, true, 'C, the newest staging passed, is offered');
  assert.equal(decide(C).result, 'maya approved cccccccccccc for production');
  assert.equal(decide(B).ok, true, 'B passed staging after A, which is live');
  assert.equal(decide(B).result, 'maya approved bbbbbbbbbbbb for production; cccccccccccc is offered after it');
  assert.match(decide(A).rule, /^production offers cccccccccccc; aaaaaaaaaaaa is not one to approve: production already ran it/);
  assert.match(decide(D).rule, /^production offers cccccccccccc; dddddddddddd is not one to approve: staging never passed it/);
  assert.equal(decide(C, 'refuse').ok, true);
  // older than what is live, and never run here: staging passed E before A, which is live
  const E = SHA('e');
  const older = runs(['staging', E, passed(5)], ['staging', A, passed(10)], ['staging', C, passed(40)], ['production', A, passed(20)]);
  assert.match(RELEASE_VERBS.approve.decide(ask('approve', E), CTL_VIEW(older)).rule, /^production offers cccccccccccc; eeeeeeeeeeee is not one to approve: it is older than aaaaaaaaaaaa, live in production/);
});

test('repair: who may repair a broken stage, with which commit; approve is not the way out of a broken stage', () => {
  const broken = runs(['development', A, passed()], ['staging', A, passed(20)], ['staging', B, { state: 'broken', at: 40, why: 'the way back failed' }]);
  const repair = (caller, stage, more = {}, commit = A) => RELEASE_VERBS.repair.decide(ask('repair', commit, caller, stage), deepFreeze({ ...CTL_VIEW(broken), ...more }));
  const person = (name) => ({ kind: 'person', name });
  // staging names no approver: any person of people may
  const done = repair(person('sam'), 'staging');
  assert.equal(done.ok, true, done.rule);
  assert.deepEqual(done.effects, [{ kind: 'approval', approval: { project: 'harbour', stage: 'staging', commit: A, verdict: 'repair', by: 'sam', at: 500, request: 7 } }]);
  assert.match(done.result, /^sam repairs staging with aaaaaaaaaaaa/);
  // a project with no people: the owner the fleet file names, and nobody else
  const nobody = { projects: [{ project: 'harbour', people: [], stages: STAGES, forbids: [] }] };
  assert.equal(repair(person('ada'), 'staging', { ...nobody, owner: 'ada' }).ok, true);
  assert.match(repair(person('sam'), 'staging', { ...nobody, owner: 'ada' }).rule, /^sam may not repair staging: ada may/);
  assert.match(repair(person('sam'), 'staging', { ...nobody, owner: null }).rule, /nobody may: name an owner in \.runline\/fleet\.yaml/);
  // a stage that names approvers: only them
  const prodBroken = runs(['development', A, passed()], ['staging', A, passed(20)], ['production', A, passed(30)], ['production', B, { state: 'broken', at: 40, why: 'the way back failed' }]);
  const inProd = (name) => RELEASE_VERBS.repair.decide(ask('repair', A, person(name), 'production'), CTL_VIEW(prodBroken));
  assert.equal(inProd('maya').ok, true);
  assert.match(inProd('sam').rule, /^sam may not repair production: maya may/);
  // only a broken stage, only a commit the stage before passed, never an attempt
  assert.match(RELEASE_VERBS.repair.decide(ask('repair', A, person('maya'), 'production'), CTL_VIEW(waitingA)).rule, /^production is not broken: repair is for a broken stage/);
  assert.match(repair(person('sam'), 'staging', {}, C).rule, /^development never passed cccccccccccc/);
  assert.match(repair({ kind: 'attempt', attempt: 'harbour/billing/1.1/a1' }, 'staging').rule, /^an attempt never/);
  // approve on a broken stage points at repair
  assert.match(RELEASE_VERBS.approve.decide(ask('approve', A, person('sam'), 'staging'), CTL_VIEW(broken)).rule, /^staging is broken: runline work ctl repair/);
});

test('a repair starts its commit without waiting for approval, as a repair; an approval does not', () => {
  const broken = runs(['development', A, passed()], ['development', B, { state: 'broken', at: 40, why: 'the way back failed' }]);
  const repaired = view({ stageRuns: broken, merges: merged(A, B, C), approvals: [approval('development', A, 'repair', 'sam', 41)] });
  assert.deepEqual(releaseActions(repaired)[0], { kind: 'start', stage: 'development', commit: A, waitsApproval: false, repair: { by: 'sam' } });
  const approved = view({ stageRuns: broken, merges: merged(A, B, C), approvals: [approval('development', A, 'approve', 'sam', 41)] });
  assert.ok(!releaseActions(approved).some((a) => a.stage === 'development'), 'an approval is not a repair');
});
