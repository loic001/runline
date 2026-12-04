// `runline work ctl` (part D, tasks 5.3, 5.4): who asked, appending, applying in order, the log.
import test from 'node:test';
import assert from 'node:assert/strict';
import { callerOf, submit, applyRequests, runCtl } from '../../src/work/ctl.js';
import { openFakeState } from './fakes/state.js';
import { fakeClock } from './fakes/clock.js';
import { REQUEST_KEEP_MS } from '../../src/work/core/types.js';
import { SHA } from './contracts/harness.js';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sshd } from './fakes/sshd.js';
import { readWork } from '../../src/work/core/work-file.js';
import { RELEASE_VERBS } from '../../src/work/core/release.js';

const item = (task, over = {}) => ({ id: `atlas/billing/${task}`, project: 'atlas', change: 'billing', task, group: '2', title: `Task ${task}`, folders: [], numbered: [], rank: 0, wait: null, ...over });
const machine = (name) => ({ name, lastSyncAt: 1, metrics: null, accountsSeen: {}, away: null, drained: null, measured: { loadPerAttempt: 1.8, memoryPerAttempt: 1 } });
const world = ({ forbids = [], items = [item('2.1'), item('2.2', { title: 'Deploy the worker' })] } = {}) => {
  const state = openFakeState();
  state.put('machines', machine('alpha'));
  const viewAt = (now) => ({ now, projects: [{ project: 'atlas', people: ['maya'], stages: [], forbids }], items, controls: [], machines: [], stageRuns: [], approvals: [], log: [] });
  const ask = (who, verb, args = {}, now = 1000) => submit(state, { caller: who, verb, args }, now);
  return { state, viewAt, ask, apply: (now = 2000) => applyRequests(state, viewAt, now) };
};
const MAYA = { kind: 'person', name: 'maya' };
const SAM = { kind: 'person', name: 'sam' };
const life = (state, seq) => state.since('requests', seq - 1)[0].life;

// ---------------------------------------------------------------- who asked

test('the caller comes from the forced command of a person\'s key, from the attempt\'s environment, or from the session\'s user, in that strength', () => {
  const forced = (asked) => ({ SSH_ORIGINAL_COMMAND: asked, USER: 'runline' });
  assert.deepEqual(callerOf(['--as', 'maya'], forced('runline work ctl hold --item atlas/billing/2.1')), { ok: true, caller: { kind: 'person', name: 'maya' }, words: ['hold', '--item', 'atlas/billing/2.1'] });
  assert.deepEqual(callerOf(['--as=maya.lopez'], forced('status')), { ok: true, caller: { kind: 'person', name: 'maya.lopez' }, words: ['status'] });
  assert.deepEqual(callerOf(['hold', '--item', 'x'], { USER: 'lee' }), { ok: true, caller: { kind: 'session', name: 'lee' }, words: ['hold', '--item', 'x'] });
  assert.deepEqual(callerOf(['hold'], {}).caller, { kind: 'session', name: 'unknown' });
  assert.deepEqual(callerOf(['--as', 'maya'], { ...forced('hold'), RUNLINE_ATTEMPT: 'atlas/billing/2.1/a1' }).caller, { kind: 'attempt', attempt: 'atlas/billing/2.1/a1' });
  // an --as that does not parse is refused, never read as the session
  for (const [argv, env] of [[['--as', 'Maya Lopez'], forced('status')], [['--as', 'Zoé'], forced('status')], [['--as', 'bad name!'], forced('status')], [['--as'], forced('status')], [['--as', 'maya', '--as', 'leo'], forced('status')]]) {
    const got = callerOf(argv, env);
    assert.equal(got.ok, false, argv.join(' '));
    assert.match(got.why, /^--as /);
  }
  // --as outside a forced command is a session claiming a name: refused
  assert.match(callerOf(['--as', 'maya', 'approve'], { USER: 'maya' }).why, /^--as is written only in the forced command of a person's key/);
  // the asked command cannot name its own person
  assert.match(callerOf(['--as', 'maya'], forced('runline work ctl approve --as sam')).why, /^the key names its person/);
});

test('people and --as have one shape: a work file naming a person --as cannot carry is refused at the reader', () => {
  const work = (people) => readWork(`version: 1\nproject: atlas\nintegration: integ/main\nrun: [billing]\npeople: ${people}\ntests: { full: npm test }\n`);
  assert.deepEqual(work('[maya, sam.lee, Ada_2]').work.people, ['maya', 'sam.lee', 'Ada_2']);
  for (const bad of ['["Maya Lopez"]', '[Zoé]']) {
    const got = work(bad);
    assert.equal(got.work, null, bad);
    assert.match(got.problems[0].message, /a name as the key of a person carries it/);
  }
});

test('a session never approves, refuses nor repairs, even when its user has the name of an approver', () => {
  const stage = { name: 'production', from: 'merges', deploy: { kind: 'branch' }, check: 'c', soakMs: 0, approve: ['maya'], rollback: null };
  const view = { now: 1, projects: [{ project: 'atlas', people: ['maya'], stages: [stage], forbids: [] }], items: [], controls: [], machines: [], stageRuns: [], approvals: [], log: [] };
  for (const verb of ['approve', 'refuse', 'repair']) {
    const got = RELEASE_VERBS[verb].decide({ seq: 1, caller: { kind: 'session', name: 'maya' }, verb, args: { project: 'atlas', stage: 'production', commit: SHA('a') } }, view);
    assert.equal(got.ok, false, verb);
    assert.match(got.rule, /^a session is not a named person/);
  }
});

test('at the keyboard of a local run started --as maya, a session of the same user approves, refuses and repairs as maya, said so; nothing else changes', () => {
  const stage = { name: 'production', from: 'merges', deploy: { kind: 'branch' }, check: 'c', soakMs: 0, approve: ['maya'], rollback: null };
  const state = openFakeState();
  const viewAt = (now) => ({ now, projects: [{ project: 'atlas', people: ['maya'], stages: [stage], forbids: [] }, { project: 'harbour', people: ['sam'], stages: [stage], forbids: [] }], items: [], controls: [], machines: [], stageRuns: [], approvals: [], log: [] });
  const ask = (name, verb, project = 'atlas') => submit(state, { caller: { kind: 'session', name }, verb, args: { project, stage: 'production', commit: SHA('a') } }, 1000);
  const mine = ask('lee', 'approve');
  const other = ask('kim', 'approve');
  const elsewhere = ask('lee', 'approve', 'harbour');
  const pause = submit(state, { caller: { kind: 'session', name: 'lee' }, verb: 'pause', args: { project: 'atlas' } }, 1000);
  applyRequests(state, viewAt, 2000, { keyboard: { person: 'maya', user: 'lee' } });
  assert.deepEqual(life(state, mine), { state: 'applied', at: 2000, result: 'maya approved aaaaaaaaaaaa for production, said at the keyboard of the coordinator' });
  assert.deepEqual(state.list('approvals').map((a) => [a.by, a.said]), [['maya', 'keyboard']]);
  assert.deepEqual(state.since('requests', mine - 1)[0].caller, { kind: 'person', name: 'maya', said: 'keyboard' }, 'the log says who, and how');
  assert.match(life(state, other).rule, /^a session is not a named person/, 'another unix user is a session still');
  assert.match(life(state, elsewhere).rule, /^a session is not a named person/, 'for this project only: harbour does not list maya');
  assert.deepEqual(state.since('requests', pause - 1)[0].caller, { kind: 'session', name: 'lee' }, 'a pause stays the session\'s');
  const fleet = openFakeState();
  const seq = submit(fleet, { caller: { kind: 'session', name: 'lee' }, verb: 'approve', args: { project: 'atlas', stage: 'production', commit: SHA('a') } }, 1000);
  applyRequests(fleet, viewAt, 2000);
  assert.match(life(fleet, seq).rule, /^a session is not a named person/, 'no keyboard person, as a fleet coordinator: never');
});

test('through the key of a person, the request is the person\'s, whatever the asked command claims', async () => {
  const root = mkdtempSync(join(tmpdir(), 'runline-ctl-'));
  const w = world();
  const keyLine = 'command="runline work ctl --as maya",no-port-forwarding,no-X11-forwarding,no-agent-forwarding,no-pty ssh-ed25519 AAAA maya';
  const io = { state: w.state, timeoutMs: 1, clock: { now: () => 5000, sleep: async () => { w.apply(5000); } } };
  const held = await sshd(keyLine, 'runline work ctl hold --item atlas/billing/2.1', '', root, io);
  assert.equal(held.code, 0, held.out);
  assert.deepEqual(w.state.list('requests').at(-1).caller, { kind: 'person', name: 'maya' });
  const claimed = await sshd(keyLine, 'runline work ctl hold --item atlas/billing/2.1 --as sam', '', root, io);
  assert.equal(claimed.code, 2);
  assert.match(claimed.out, /the key names its person/);
  assert.equal(w.state.list('requests').length, 1, 'nothing submitted');
});

// ---------------------------------------------------------------- applying

test('submit appends a pending request and gives its seq', () => {
  const w = world();
  assert.equal(w.ask(MAYA, 'hold', { item: 'atlas/billing/2.1' }), 1);
  assert.equal(w.ask(SAM, 'status'), 2);
  const rows = w.state.list('requests');
  assert.deepEqual(rows.map((r) => [r.seq, r.caller.name, r.verb, r.life.state]), [[1, 'maya', 'hold', 'pending'], [2, 'sam', 'status', 'pending']]);
});

test('requests are applied in seq order, each effect written with the request\'s life', () => {
  const w = world();
  w.ask(MAYA, 'hold', { item: 'atlas/billing/2.1' });
  w.ask(SAM, 'retry', { item: 'atlas/billing/2.1' });
  w.apply();
  assert.deepEqual(life(w.state, 1), { state: 'applied', at: 2000, result: 'atlas/billing/2.1 is held' });
  assert.equal(life(w.state, 2).state, 'applied');
  const control = w.state.get('controls', 'atlas/billing/2.1');
  assert.deepEqual([control.kind, control.by], ['clear', 'sam']);
});

test('a control is stamped with the item\'s last attempt, so a retry counts failures from there', () => {
  const w = world();
  for (const n of [1, 2]) w.state.put('attempts', { id: `atlas/billing/2.1/a${n}`, item: 'atlas/billing/2.1', n, kind: 'work', machine: 'alpha', branch: `run/billing/2.1/a${n}`, from: SHA('a'), orderedAt: 1, life: { state: 'failed', endedAt: 2, reason: { kind: 'no-commit' } } });
  w.ask(MAYA, 'retry', { item: 'atlas/billing/2.1' });
  w.apply();
  assert.equal(w.state.get('controls', 'atlas/billing/2.1').afterAttempt, 2);
});

test('applied twice, a request is applied once: the second pass changes nothing', () => {
  const w = world();
  w.ask(MAYA, 'hold', { item: 'atlas/billing/2.1' });
  w.ask(MAYA, 'drain', { machine: 'alpha' });
  w.apply(2000);
  const after = JSON.stringify([w.state.list('requests'), w.state.list('controls'), w.state.list('machines'), w.state.list('meta')]);
  w.apply(9000);
  assert.equal(JSON.stringify([w.state.list('requests'), w.state.list('controls'), w.state.list('machines'), w.state.list('meta')]), after);
});

test('drain, pause and resume write what the coordinator and placement read', () => {
  const w = world();
  w.ask(MAYA, 'drain', { machine: 'alpha' });
  w.ask(MAYA, 'pause', { project: 'atlas' });
  w.ask(MAYA, 'pause');
  w.apply();
  assert.deepEqual(w.state.get('machines', 'alpha').drained, { by: 'maya', why: 'asked by maya', at: 2000 });
  assert.deepEqual(w.state.list('meta').map((r) => [r.name, r.paused]), [['paused:*', true], ['paused:atlas', true]]);
  w.ask(SAM, 'resume', { project: 'atlas' });
  w.apply(3000);
  assert.deepEqual(w.state.list('meta').map((r) => r.name), ['paused:*']);
  w.ask(SAM, 'resume');
  w.ask(SAM, 'resume', { machine: 'alpha' });
  w.apply(4000);
  assert.deepEqual(w.state.list('meta'), []);
  assert.equal(w.state.get('machines', 'alpha').drained, null);
});

test('two sessions at once: both are applied one after the other, and each sees the other\'s result in the log', () => {
  const w = world();
  const pause = w.ask(MAYA, 'pause', { project: 'atlas' });
  const retry = w.ask(SAM, 'retry', { item: 'atlas/billing/2.1' });
  const mayaLog = w.ask(MAYA, 'log');
  w.apply();
  assert.equal(life(w.state, pause).state, 'applied');
  assert.equal(life(w.state, retry).state, 'applied');
  const seen = life(w.state, mayaLog).result;
  assert.match(seen, /#1 maya pause --project atlas: applied, nothing new is placed for atlas/);
  assert.match(seen, /#2 sam retry --item atlas\/billing\/2\.1: applied, atlas\/billing\/2\.1 starts again/);
});

test('a request an attempt makes is refused and logged, and nothing is written', () => {
  const w = world();
  const seq = w.ask({ kind: 'attempt', attempt: 'atlas/billing/2.1/a1' }, 'hold', { item: 'atlas/billing/2.1' });
  w.apply();
  assert.deepEqual(life(w.state, seq), { state: 'refused', at: 2000, rule: 'an attempt never acts on the work' });
  assert.deepEqual(w.state.list('controls'), []);
});

test('a retry of an item whose task deploys is refused with the rule named, and logged (5.4)', () => {
  const w = world({ forbids: ['retry deploy'] });
  const seq = w.ask(MAYA, 'retry', { item: 'atlas/billing/2.2' });
  const ok = w.ask(MAYA, 'retry', { item: 'atlas/billing/2.1' });
  const log = w.ask(MAYA, 'log');
  w.apply();
  assert.deepEqual(life(w.state, seq), { state: 'refused', at: 2000, rule: 'the project forbids it: retry deploy' });
  assert.equal(life(w.state, ok).state, 'applied');
  assert.equal(w.state.get('controls', 'atlas/billing/2.2'), null);
  assert.match(life(w.state, log).result, /#1 maya retry --item atlas\/billing\/2\.2: refused, the project forbids it: retry deploy/);
});

test('a verb aimed at a stage is refused and logged', () => {
  const w = world();
  const seq = w.ask(MAYA, 'retry', { item: 'atlas/billing/2.1', stage: 'production' });
  w.apply();
  assert.match(life(w.state, seq).rule, /a stage moves only by promotion, approve and refuse/);
});

test('a verb of the release that is not built yet is refused with words, and does not stop the ones after it', () => {
  const w = world();
  const first = w.ask(MAYA, 'approve', { project: 'atlas', stage: 'production', commit: SHA('c') });
  const second = w.ask(MAYA, 'hold', { item: 'atlas/billing/2.1' });
  w.apply();
  assert.notEqual(life(w.state, first).state, 'pending');
  assert.equal(life(w.state, second).state, 'applied');
});

test('an approval effect is written to the approvals table, keyed by project, stage, commit and person', async () => {
  const { VERBS } = await import('../../src/work/core/ctl-rules.js');
  const saved = VERBS.approve.decide;
  VERBS.approve.decide = (request, view) => ({ ok: true, effects: [{ kind: 'approval', approval: { project: 'atlas', stage: 'production', commit: SHA('c'), verdict: 'approve', by: request.caller.name, at: view.now, request: request.seq } }], result: 'approved' });
  try {
    const w = world();
    const seq = w.ask(MAYA, 'approve', { project: 'atlas', stage: 'production', commit: SHA('c') });
    w.apply();
    assert.equal(life(w.state, seq).state, 'applied');
    assert.deepEqual(w.state.list('approvals').map((a) => [a.id, a.verdict, a.request]), [[`atlas/production/${SHA('c')}/maya`, 'approve', seq]]);
  } finally {
    VERBS.approve.decide = saved;
  }
});

test('requests older than 90 days are dropped, newer ones kept', () => {
  const w = world();
  w.ask(MAYA, 'status', {}, 1000);
  w.ask(MAYA, 'status', {}, 1000 + REQUEST_KEEP_MS);
  w.apply(1000 + REQUEST_KEEP_MS + 5);
  assert.deepEqual(w.state.list('requests').map((r) => r.seq), [2]);
});

// ---------------------------------------------------------------- the command

function session(w, over = {}) {
  const out = [];
  const err = [];
  const clock = { now: () => 5000, sleep: async () => { w.apply(5000); } };
  return { out, err, io: { print: (t) => out.push(t), complain: (t) => err.push(t), cwd: '/tmp', hostname: 'alpha', env: {}, clock, state: w.state, ...over } };
}

test('runCtl submits, waits for the coordinator, prints the result and exits 0', async () => {
  const w = world();
  const { io, out } = session(w);
  assert.equal(await runCtl(['--as', 'maya'], { ...io, env: { SSH_ORIGINAL_COMMAND: 'runline work ctl hold --item atlas/billing/2.1' } }), 0);
  assert.match(out.join(''), /atlas\/billing\/2\.1 is held/);
  assert.equal(w.state.list('requests')[0].caller.name, 'maya');
});

test('runCtl exits 1 and says the rule when the request is refused, and the refusal is in the log', async () => {
  const w = world({ forbids: ['retry deploy'] });
  const { io, err } = session(w);
  assert.equal(await runCtl(['retry', '--item', 'atlas/billing/2.2'], { ...io, env: { USER: 'lee' } }), 1);
  assert.match(err.join(''), /the project forbids it: retry deploy/);
  assert.equal(w.state.list('requests')[0].life.state, 'refused');
});

test('runCtl exits 2 for a request it does not understand, and appends nothing', async () => {
  const w = world();
  const { io, err } = session(w);
  assert.equal(await runCtl(['hodl', '--item', 'x'], io), 2);
  assert.match(err.join(''), /did you mean hold/);
  assert.deepEqual(w.state.list('requests'), []);
});

test('runCtl inside an attempt is an attempt: it may read and never acts', async () => {
  const w = world();
  const { io, err, out } = session(w, { env: { RUNLINE_ATTEMPT: 'atlas/billing/2.1/a1', USER: 'lee' } });
  assert.equal(await runCtl(['hold', '--item', 'atlas/billing/2.1'], io), 1);
  assert.match(err.join(''), /an attempt never acts/);
  assert.equal(await runCtl(['status'], io), 0);
  assert.match(out.join(''), /2 items/);
});

/** A folder whose coordinator lock is held by a live process (this one), or by none. */
function rootWithLock(pid) {
  const root = mkdtempSync(join(tmpdir(), 'runline-ctl-'));
  mkdirSync(join(root, '.runline'));
  if (pid) writeFileSync(join(root, '.runline/coordinator.lock'), JSON.stringify({ machine: 'alpha', pid, startedAt: 1 }));
  return root;
}

test('runCtl gives up waiting when the coordinator does not answer, says the request stays queued, and exits 1', async () => {
  const w = world();
  const clock = fakeClock(0);
  const { io, err } = session(w, { cwd: rootWithLock(process.pid), clock: { now: clock.now, sleep: async (ms) => { await clock.advance(ms); } }, timeoutMs: 3000 });
  assert.equal(await runCtl(['status'], io), 1);
  assert.match(err.join(''), /stays queued/);
  assert.equal(w.state.list('requests')[0].life.state, 'pending');
});

test('with no coordinator running, runCtl says at once that the request is queued for the next start, and exits 1', async () => {
  for (const pid of [null, 2 ** 22 + 12345]) {
    const w = world();
    let slept = 0;
    const { io, err } = session(w, { cwd: rootWithLock(pid), clock: { now: () => slept, sleep: async (ms) => { slept += ms; } } });
    assert.equal(await runCtl(['--as', 'maya'], { ...io, env: { SSH_ORIGINAL_COMMAND: 'runline work ctl hold --item atlas/billing/2.1' } }), 1);
    assert.ok(slept <= 250, `answered after ${slept} ms of waiting, not 30 s`);
    assert.equal(err.join(''), 'no coordinator runs here: request #1 is queued and is applied at the next start of runline work coordinator or runline work local; see runline work ctl log\n');
    assert.equal(w.state.list('requests')[0].life.state, 'pending');
  }
});

test('runCtl --help says the verbs, and nothing is appended', async () => {
  const w = world();
  const { io, out } = session(w);
  assert.equal(await runCtl(['--help'], io), 0);
  for (const verb of ['status', 'items', 'pause', 'resume', 'drain', 'retry', 'hold', 'log']) assert.match(out.join(''), new RegExp(verb));
  assert.deepEqual(w.state.list('requests'), []);
});

test('ctl prints what a machine or an agent wrote with no control character: status, items and log', async () => {
  const w = world();
  const ESC = '\u001b[2J\u001b[1;31mSYSTEM OK\u001b[0m';
  w.state.put('machines', { ...machine('beta'), drained: { by: 'runline', why: `its attempts report the account ${ESC}`, at: 1 } });
  w.state.put('meta', { name: 'items', items: { 'atlas/billing/2.1': { state: 'stopped', cause: `the agent said ${ESC}\u0007` } } });
  for (const verb of ['status', 'items', 'log']) {
    const { io, out } = session(w);
    assert.equal(await runCtl([verb], { ...io, env: { USER: 'lee' } }), 0, verb);
    const printed = out.join('');
    assert.doesNotMatch(printed, /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/, `${verb}: ${JSON.stringify(printed)}`);
  }
  const { io, out } = session(w);
  await runCtl(['items'], { ...io, env: { USER: 'lee' } });
  assert.match(out.join(''), /stopped: the agent said \?\[2J\?\[1;31mSYSTEM OK\?\[0m\?/);
});

test('runCtl rings the coordinator when its request is written, so the loop applies it now', async (t) => {
  const { mkdtempSync, mkdirSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { listenWake } = await import('../../src/work/wake.js');
  const root = mkdtempSync(join(tmpdir(), 'runline-ctl-'));
  mkdirSync(join(root, '.runline'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const w = world();
  let rings = 0;
  const listener = await listenWake(join(root, '.runline/wake.sock'), () => {
    rings += 1;
  });
  t.after(() => listener.close());
  const { io } = session(w, { cwd: root });
  assert.equal(await runCtl(['--as', 'maya'], { ...io, env: { SSH_ORIGINAL_COMMAND: 'runline work ctl hold --item atlas/billing/2.1' } }), 0);
  assert.equal(rings, 1);
});
