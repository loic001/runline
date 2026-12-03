// `runline work ctl` (part D, tasks 5.3, 5.4): who asked, appending, applying in order, the log.
import test from 'node:test';
import assert from 'node:assert/strict';
import { callerOf, submit, applyRequests, runCtl } from '../../src/work/ctl.js';
import { openFakeState } from './fakes/state.js';
import { fakeClock } from './fakes/clock.js';
import { REQUEST_KEEP_MS } from '../../src/work/core/types.js';
import { SHA } from './contracts/harness.js';

const item = (task, over = {}) => ({ id: `atlas/billing/${task}`, project: 'atlas', change: 'billing', task, group: '2', title: `Task ${task}`, folders: [], numbered: [], rank: 0, wait: null, ...over });
const machine = (name) => ({ name, lastSyncAt: 1, metrics: null, accountSeen: null, away: null, drained: null, measured: { loadPerAttempt: 1.8, memoryPerAttempt: 1 } });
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

test('the caller comes from the forced command, from the attempt\'s environment, or from the session\'s user, in that strength', () => {
  assert.deepEqual(callerOf(['--as', 'maya', 'hold'], {}), { kind: 'person', name: 'maya' });
  assert.deepEqual(callerOf(['hold', '--as=sam'], { USER: 'root' }), { kind: 'person', name: 'sam' });
  assert.deepEqual(callerOf(['hold'], { USER: 'lee' }), { kind: 'session', name: 'lee' });
  assert.deepEqual(callerOf(['hold'], {}), { kind: 'session', name: 'unknown' });
  assert.deepEqual(callerOf(['--as', 'maya', 'hold'], { RUNLINE_ATTEMPT: 'atlas/billing/2.1/a1', USER: 'lee' }), { kind: 'attempt', attempt: 'atlas/billing/2.1/a1' });
  assert.deepEqual(callerOf(['--as', 'bad name!'], { USER: 'lee' }), { kind: 'session', name: 'lee' });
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
  assert.equal(await runCtl(['--as', 'maya', 'hold', '--item', 'atlas/billing/2.1'], io), 0);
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

test('runCtl gives up waiting when the coordinator does not answer, says the request stays queued, and exits 1', async () => {
  const w = world();
  const clock = fakeClock(0);
  const { io, err } = session(w, { clock: { now: clock.now, sleep: async (ms) => { await clock.advance(ms); } }, timeoutMs: 3000 });
  assert.equal(await runCtl(['status'], io), 1);
  assert.match(err.join(''), /stays queued/);
  assert.equal(w.state.list('requests')[0].life.state, 'pending');
});

test('runCtl --help says the verbs, and nothing is appended', async () => {
  const w = world();
  const { io, out } = session(w);
  assert.equal(await runCtl(['--help'], io), 0);
  for (const verb of ['status', 'items', 'pause', 'resume', 'drain', 'retry', 'hold', 'log']) assert.match(out.join(''), new RegExp(verb));
  assert.deepEqual(w.state.list('requests'), []);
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
  assert.equal(await runCtl(['--as', 'maya', 'hold', '--item', 'atlas/billing/2.1'], io), 0);
  assert.equal(rings, 1);
});
