// What ctl may do (part D, tasks 5.3, 5.4): parsing a request, the verbs, the shared refusals.
import test from 'node:test';
import assert from 'node:assert/strict';
import { VERBS, parseRequest, decide } from '../../src/work/core/ctl-rules.js';
import { deepFreeze, SHA } from './contracts/harness.js';

const MAYA = { kind: 'person', name: 'maya' };
const item = (task, over = {}) => ({ id: `atlas/billing/${task}`, project: 'atlas', change: 'billing', task, group: '2', title: `Task ${task}`, folders: [], numbered: [], rank: 0, wait: null, ...over });
const attempt = (task, n, life, over = {}) => ({ id: `atlas/billing/${task}/a${n}`, item: `atlas/billing/${task}`, n, kind: 'work', machine: 'beta', branch: `run/billing/${task}/a${n}`, from: SHA('a'), orderedAt: 1, life, ...over });
const view = (over = {}) => deepFreeze({
  now: 100,
  projects: [{ project: 'atlas', people: ['maya', 'sam'], stages: [], forbids: [] }, { project: 'harbour', people: [], stages: [], forbids: [] }],
  items: [item('2.1'), item('2.2', { title: 'Deploy the worker' })],
  controls: [], machines: [{ name: 'alpha', lastSyncAt: 90, metrics: null, accountSeen: null, away: null, drained: null, measured: { loadPerAttempt: 1.8, memoryPerAttempt: 1 } }, { name: 'beta', lastSyncAt: 80, metrics: null, accountSeen: null, away: null, drained: { by: 'sam', why: 'reboot', at: 50 }, measured: { loadPerAttempt: 1.8, memoryPerAttempt: 1 } }],
  stageRuns: [], approvals: [], log: [], attempts: [], merges: [], ...over,
});
const request = (verb, args = {}, caller = MAYA, seq = 1) => deepFreeze({ seq, at: 90, caller, verb, args, life: { state: 'pending' } });

// ---------------------------------------------------------------- parsing

test('a request is read from words: the verb and its arguments by name', () => {
  assert.deepEqual(parseRequest(['hold', '--item', 'atlas/billing/2.1'], MAYA), { ok: true, verb: 'hold', args: { item: 'atlas/billing/2.1' } });
  assert.deepEqual(parseRequest(['pause'], MAYA), { ok: true, verb: 'pause', args: {} });
  assert.deepEqual(parseRequest(['drain', '--machine=alpha'], MAYA), { ok: true, verb: 'drain', args: { machine: 'alpha' } });
  assert.deepEqual(parseRequest(['status'], MAYA), { ok: true, verb: 'status', args: {} });
});

test('a verb or an argument that is not known, a missing or repeated argument, odd characters: refused with words', () => {
  const bad = (argv, words) => {
    const got = parseRequest(argv, MAYA);
    assert.equal(got.ok, false, argv.join(' '));
    assert.match(got.why, words, argv.join(' '));
  };
  bad([], /which verb/);
  bad(['deploy'], /does not know deploy/);
  bad(['hodl'], /did you mean hold/);
  bad(['hold'], /needs --item/);
  bad(['hold', '--item'], /needs a value/);
  bad(['hold', '--item', 'a', '--item', 'b'], /twice/);
  bad(['hold', '--nope', 'x'], /does not know --nope/);
  bad(['hold', 'atlas/billing/2.1'], /words/);
  bad(['hold', '--item', 'a\u001b[2Jb'], /character/);
  bad(['hold', '--item', 'x'.repeat(300)], /long/);
});

test('every verb of the plan is in the table, E\'s three come from the release', () => {
  assert.deepEqual(Object.keys(VERBS).sort(), ['approve', 'drain', 'hold', 'items', 'log', 'pause', 'refuse', 'repair', 'resume', 'retry', 'status', 'unpause']);
});

// ---------------------------------------------------------------- the shared rules

test('an attempt never acts, whatever the verb, but it may read', () => {
  const attemptCaller = { kind: 'attempt', attempt: 'atlas/billing/2.1/a1' };
  for (const verb of ['pause', 'resume', 'drain', 'retry', 'hold', 'approve', 'refuse', 'repair', 'unpause']) {
    const got = decide(request(verb, { item: 'atlas/billing/2.1', machine: 'alpha', project: 'atlas', stage: 'staging', commit: SHA('c'), account: 'main' }, attemptCaller), view());
    assert.deepEqual(got, { ok: false, rule: 'an attempt never acts on the work' }, verb);
  }
  for (const verb of ['status', 'items', 'log']) assert.equal(decide(request(verb, {}, attemptCaller), view()).ok, true, verb);
});

test('a verb that is not known is refused with its name', () => {
  assert.deepEqual(decide(request('deploy'), view()), { ok: false, rule: 'ctl does not know deploy' });
});

test('a stage is not an item: any verb of the work aimed at a stage is refused, with the rule', () => {
  for (const verb of ['retry', 'hold', 'drain', 'pause']) {
    const got = decide(request(verb, { stage: 'production', item: 'atlas/billing/2.1', machine: 'alpha' }), view());
    assert.equal(got.ok, false, verb);
    assert.match(got.rule, /a stage moves only by promotion, approve and refuse/);
  }
  assert.match(decide(request('hold', { item: 'atlas/billing/2.1', commit: SHA('c') }), view()).rule, /hold does not take --commit/);
});

test('what the project forbids is refused with the rule named: a verb, or a verb on items about a word', () => {
  const forbids = (...rules) => view({ projects: [{ project: 'atlas', people: [], stages: [], forbids: rules }] });
  const retry = request('retry', { item: 'atlas/billing/2.2' });
  const got = decide(retry, forbids('retry deploy'));
  assert.deepEqual(got, { ok: false, rule: 'the project forbids it: retry deploy' });
  assert.equal(decide(request('retry', { item: 'atlas/billing/2.1' }), forbids('retry deploy')).ok, true);
  assert.equal(decide(retry, forbids('hold deploy')).ok, true);
  assert.equal(decide(request('hold', { item: 'atlas/billing/2.1' }), forbids('hold')).ok, false);
  assert.equal(decide(request('retry', { item: 'atlas/billing/2.2' }), forbids('retry Deploy')).ok, false, 'a word is read without its case');
  assert.equal(decide(request('retry', { item: 'atlas/billing/2.2' }), forbids('retry deploys')).ok, true, 'a whole word');
});

// ---------------------------------------------------------------- the verbs

test('hold writes one control and says so; held twice is held, no new word', () => {
  const got = decide(request('hold', { item: 'atlas/billing/2.1' }), view());
  assert.equal(got.ok, true);
  assert.deepEqual(got.effects.map((e) => [e.kind, e.control.item, e.control.kind, e.control.by, e.control.at]), [['control', 'atlas/billing/2.1', 'hold', 'maya', 100]]);
  assert.match(got.result, /atlas\/billing\/2\.1 is held/);
  assert.deepEqual(decide(request('hold', { item: 'atlas/billing/2.1' }), view()), got);
  const held = view({ controls: [{ item: 'atlas/billing/2.1', kind: 'hold', reason: 'x', by: 'sam', at: 50, afterAttempt: 1 }] });
  const again = decide(request('hold', { item: 'atlas/billing/2.1' }), held);
  assert.equal(again.ok, true);
  assert.deepEqual(again.effects, []);
});

test('retry writes a clear control, so the failures count from here; an unknown item is refused', () => {
  const got = decide(request('retry', { item: 'atlas/billing/2.1' }), view());
  assert.equal(got.ok, true);
  assert.deepEqual(got.effects.map((e) => [e.control.kind, e.control.by]), [['clear', 'maya']]);
  assert.deepEqual(decide(request('retry', { item: 'atlas/billing/9.9' }), view()), { ok: false, rule: 'no item atlas/billing/9.9' });
});

test('pause and resume: one project or all, a project that is not known is refused', () => {
  assert.deepEqual(decide(request('pause', { project: 'atlas' }), view()).effects, [{ kind: 'placement', project: 'atlas', paused: true }]);
  assert.deepEqual(decide(request('pause'), view()).effects, [{ kind: 'placement', project: null, paused: true }]);
  assert.deepEqual(decide(request('resume', { project: 'atlas' }), view()).effects, [{ kind: 'placement', project: 'atlas', paused: false }]);
  assert.deepEqual(decide(request('pause', { project: 'ghost' }), view()), { ok: false, rule: 'no project ghost' });
});

test('drain: a machine finishes and takes nothing new, with who and when; draining twice keeps the first word; resume --machine lifts it', () => {
  const got = decide(request('drain', { machine: 'alpha' }), view());
  assert.deepEqual(got.effects, [{ kind: 'machine', machine: 'alpha', drained: { by: 'maya', why: 'asked by maya', at: 100 } }]);
  assert.deepEqual(decide(request('drain', { machine: 'beta' }), view()).effects, []);
  assert.deepEqual(decide(request('drain', { machine: 'gamma' }), view()), { ok: false, rule: 'no machine gamma' });
  assert.deepEqual(decide(request('resume', { machine: 'beta' }), view()).effects, [{ kind: 'machine', machine: 'beta', drained: null }]);
  assert.deepEqual(decide(request('resume', { machine: 'alpha' }), view()).effects, []);
});

test('status, items and log only read: no effect, words that say what the coordinator holds', () => {
  const v = view({
    controls: [{ item: 'atlas/billing/2.1', kind: 'hold', reason: 'x', by: 'sam', at: 50, afterAttempt: 0 }],
    attempts: [attempt('2.2', 1, { state: 'running', startedAt: 5, head: null })],
    log: [{ seq: 1, at: 40, caller: MAYA, verb: 'hold', args: { item: 'atlas/billing/2.1' }, life: { state: 'applied', at: 41, result: 'atlas/billing/2.1 is held' } },
      { seq: 2, at: 42, caller: { kind: 'attempt', attempt: 'atlas/billing/2.2/a1' }, verb: 'retry', args: { item: 'atlas/billing/2.2' }, life: { state: 'refused', at: 43, rule: 'an attempt never acts on the work' } }],
  });
  for (const verb of ['status', 'items', 'log']) {
    const got = decide(request(verb), v);
    assert.equal(got.ok, true);
    assert.deepEqual(got.effects, []);
  }
  const items = decide(request('items'), v).result;
  assert.match(items, /atlas\/billing\/2\.1 +held by sam/);
  assert.match(items, /atlas\/billing\/2\.2 +running on beta \(atlas\/billing\/2\.2\/a1\)/);
  const status = decide(request('status'), v).result;
  assert.match(status, /2 items/);
  assert.match(status, /1 held/);
  assert.match(status, /1 running/);
  assert.match(status, /beta drained/);
  const log = decide(request('log'), v).result;
  assert.match(log, /#1 maya hold --item atlas\/billing\/2\.1: applied, atlas\/billing\/2\.1 is held/);
  assert.match(log, /#2 attempt atlas\/billing\/2\.2\/a1 retry --item atlas\/billing\/2\.2: refused, an attempt never acts on the work/);
});

test('an item the coordinator stopped after its failures is said stopped, with why, not ready', () => {
  const v = view({ itemStates: { 'atlas/billing/2.1': { state: 'stopped', cause: '3 failures, the last: the tests were red' } } });
  assert.match(decide(request('items'), v).result, /atlas\/billing\/2\.1 +stopped: 3 failures, the last: the tests were red/);
  assert.match(decide(request('status'), v).result, /1 stopped/);
});

test('status names the commit each stage offers for approval, in full, and who may give it', () => {
  const stages = [{ name: 'staging', from: 'merges', deploy: { kind: 'command', command: 'sh d.sh' }, check: 'sh c.sh', soakMs: 0, approve: [], rollback: null },
    { name: 'production', from: 'staging', deploy: { kind: 'command', command: 'sh d.sh' }, check: 'sh c.sh', soakMs: 0, approve: ['maya'], rollback: null }];
  const run = (name, seq, commit, life) => ({ id: `atlas/${name}/${seq}`, project: 'atlas', stage: name, commit, seq, life });
  const v = view({
    projects: [{ project: 'atlas', people: ['maya'], stages, forbids: [] }],
    stageRuns: [run('staging', 1, SHA('2'), { state: 'passed', at: 20 }), run('staging', 2, SHA('3'), { state: 'passed', at: 30 }), run('production', 1, SHA('2'), { state: 'awaiting-approval' })],
  });
  // staging passed 3 after 2: production offers the newest, whatever commit its run was opened on
  assert.match(decide(request('status'), v).result, new RegExp(`^awaiting approval: atlas production ${SHA('3')}, by maya$`, 'm'));
  const newest = decide(request('approve', { project: 'atlas', stage: 'production', commit: SHA('3') }), v);
  assert.deepEqual([newest.ok, newest.result], [true, `maya approved ${SHA('3').slice(0, 12)} for production`]);
  const older = decide(request('approve', { project: 'atlas', stage: 'production', commit: SHA('2') }), v);
  assert.equal(older.ok, true, 'an older commit staging passed, newer than what is live, may still be approved');
  assert.match(older.result, new RegExp(`; ${SHA('3').slice(0, 12)} is offered after it$`));
});

test('decide does not change its view and gives the same verdict twice', () => {
  const v = view();
  const r = request('hold', { item: 'atlas/billing/2.1' });
  assert.deepEqual(decide(r, v), decide(r, v));
});

test('status says where each merged item is live: the furthest stage that holds its merge', () => {
  const stage = (name, from) => ({ name, from, deploy: { kind: 'command', command: 'sh deploy.sh' }, check: 'sh check.sh', soakMs: 0, approve: [], rollback: null });
  const stages = [stage('development', 'merges'), stage('staging', 'development'), stage('production', 'staging')];
  const merged = (task, at, commit) => ({ project: 'atlas', item: `atlas/billing/${task}`, attempt: `atlas/billing/${task}/a1`, life: { state: 'merged', at, commit } });
  const run = (name, seq, commit, state, at) => ({ id: `atlas/${name}/${seq}`, project: 'atlas', stage: name, commit, seq, life: { state, at } });
  const v = view({
    projects: [{ project: 'atlas', people: ['maya'], stages, forbids: [] }],
    merges: [merged('1.1', 10, SHA('1')), merged('1.2', 20, SHA('2')), merged('1.3', 30, SHA('3'))],
    stageRuns: [run('development', 1, SHA('2'), 'passed', 25), run('development', 2, SHA('3'), 'passed', 35), run('staging', 1, SHA('2'), 'passed', 40), run('production', 1, SHA('2'), 'passed', 50)],
  });
  const status = decide(request('status'), v).result;
  assert.match(status, /^live in production: atlas\/billing\/1\.1, atlas\/billing\/1\.2$/m);
  assert.match(status, /^live in development: atlas\/billing\/1\.3$/m);
  assert.doesNotMatch(decide(request('status'), view()).result, /live in/, 'nothing merged, nothing said');
});

test('unpause takes an account of the fleet file, and clears its pause from now', () => {
  const got = decide(request('unpause', { account: 'main' }), view({ accounts: ['main'] }));
  assert.deepEqual(got.effects, [{ kind: 'usage', account: 'main', cleared: { by: 'maya', at: 100 } }]);
  assert.deepEqual(decide(request('unpause', { account: 'other' }), view({ accounts: ['main'] })), { ok: false, rule: 'no account other in .runline/fleet.yaml' });
});

test('status says what is paused and by whom: a person\'s pause, and the merger\'s alarm with its why', () => {
  const paused = [
    { name: 'paused:atlas', paused: true, by: 'merger', at: 90, why: 'the remote\'s env/production moved while the merge suite and review of atlas/billing/2.1/a1 ran' },
    { name: 'paused:*', paused: true, by: 'sam', at: 80 },
  ];
  const said = decide(request('status'), view({ paused })).result;
  assert.match(said, /^paused: atlas, by the merger: the remote's env\/production moved while the merge suite and review of atlas\/billing\/2\.1\/a1 ran; runline work ctl resume --project atlas after a look$/m);
  assert.match(said, /^paused: every project, by sam$/m);
  assert.doesNotMatch(decide(request('status'), view()).result, /paused/);
});
