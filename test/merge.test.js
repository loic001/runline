import test from 'node:test';
import assert from 'node:assert/strict';
import { merge } from '../src/core/merge.js';

const MIN = 60_000;
const NOW = 1_800_000_000_000;
const ago = (minutes) => NOW - minutes * MIN;
const snap = (id, more = {}, source = {}) => ({ schema: 1, source: { id, label: id, status: 'ok', readAt: NOW, ...source }, ...more });
const done = (at) => ({ kind: 'result', outcome: 'done', at, proof: 'journal' });
const stopped = (at, cause) => ({ kind: 'stopped', at, cause });
const attempt = (n, agentId, startedAt, lastSignAt, ...evidence) => ({ id: `x:t${n}`, agentId: `x:${agentId}`, startedAt, lastSignAt, evidence });
const agent = (id, more = {}) => ({ id: `x:${id}`, label: id, ...more });
const go = (...snaps) => merge(snaps, { now: NOW });

test('nothing in, an empty state out', () => {
  assert.deepEqual(merge([], { now: NOW }), {
    schema: 1, now: NOW, sources: [], runs: [], agents: [], attempts: [], plans: [], tasks: [], needs: [], events: [], interruptions: [],
  });
});

test('the order of the snapshots does not matter', () => {
  const a = snap('x', { agents: [agent('a'), agent('b')], attempts: [attempt(1, 'a', ago(9), ago(1))] });
  const b = snap('y', { plans: [{ id: 'y:p', title: 'P' }], tasks: [{ id: 'y:p:1', planId: 'y:p', title: 'T', done: true }] });
  assert.deepEqual(go(a, b), go(b, a));
});

test('the input is not changed', () => {
  const a = snap('x', { agents: [agent('a')], attempts: [attempt(1, 'a', ago(9), ago(1)), attempt(1, 'a', ago(9), ago(1), done(ago(1)))] });
  const before = structuredClone(a);
  go(a);
  assert.deepEqual(a, before);
});

test('an invalid snapshot is a source in error and changes no other', () => {
  const good = snap('x', { agents: [agent('a')] });
  const state = go(good, { ...snap('y'), schema: 99 }, 'garbage');
  assert.equal(state.agents.length, 1);
  assert.deepEqual(state.sources.map((s) => [s.id, s.status]), [['unreadable-3', 'error'], ['x', 'ok'], ['y', 'error']]);
  assert.match(state.sources[2].error, /schema/);
});

test('two snapshots of one source: the latest read counts', () => {
  const state = go(snap('x', { agents: [agent('new')] }), snap('x', { agents: [agent('old')] }, { readAt: NOW - 5 }));
  assert.deepEqual(state.agents.map((a) => a.label), ['new']);
  assert.equal(state.sources.length, 1);
});

test('attempts of an agent are ordered, numbered and closed by the next one', () => {
  const state = go(snap('x', { agents: [agent('a')], attempts: [attempt(2, 'a', ago(4), ago(1)), attempt(1, 'a', ago(30), ago(20))] }));
  assert.deepEqual(state.attempts.map((t) => [t.id, t.number, t.state, t.reason]), [['x:t1', 1, 'cut', 'restarted'], ['x:t2', 2, 'running', 'recent-sign']]);
  assert.equal(state.agents[0].state, 'running');
});

test('a newer attempt of another agent with the same label cuts nothing', () => {
  const state = go(snap('x', { agents: [agent('a', { label: 'same' }), agent('b', { label: 'same' })], attempts: [attempt(1, 'a', ago(9), ago(4)), attempt(2, 'b', ago(3), ago(1))] }));
  assert.deepEqual(state.attempts.map((t) => t.state), ['running', 'running']);
});

test('an older attempt that still works keeps a later done from showing', () => {
  const state = go(snap('x', { agents: [agent('a')], attempts: [attempt(1, 'a', ago(30), ago(1)), attempt(2, 'a', ago(9), ago(8), done(ago(8)))] }));
  assert.equal(state.agents[0].state, 'running');
});

test('an agent with no attempt is unknown', () => {
  assert.equal(go(snap('x', { agents: [agent('a')] })).agents[0].state, 'unknown');
});

test('one attempt told twice joins its evidence', () => {
  const state = go(snap('x', { agents: [agent('a')], attempts: [
    attempt(1, 'a', null, ago(9)),
    { ...attempt(1, 'a', ago(20), ago(12), done(ago(9)), done(ago(9))), asked: 'build', files: ['b', 'a'] },
    { ...attempt(1, 'a', ago(22), null), files: ['a'] },
  ] }));
  assert.equal(state.attempts.length, 1);
  const [t] = state.attempts;
  assert.deepEqual([t.startedAt, t.lastSignAt, t.state, t.asked, t.files, t.evidence.length], [ago(22), ago(9), 'done', 'build', ['a', 'b'], 1]);
});

test('an attempt without its agent is counted on its source, not shown', () => {
  const state = go(snap('x', { attempts: [attempt(1, 'ghost', ago(9), ago(1))] }));
  assert.equal(state.attempts.length, 0);
  assert.equal(state.sources[0].skipped, 1);
});

test('a task without its plan is counted on its source, not shown', () => {
  const state = go(snap('x', { tasks: [{ id: 'x:1', planId: 'x:ghost', title: 'T', done: true }] }));
  assert.equal(state.tasks.length, 0);
  assert.equal(state.sources[0].skipped, 1);
});

test('the same id twice is counted and shown once', () => {
  const state = go(snap('x', { agents: [agent('a'), agent('a', { label: 'other' })] }));
  assert.deepEqual(state.agents.map((a) => a.label), ['a']);
  assert.equal(state.sources[0].skipped, 1);
});

test('a link to something missing becomes no link', () => {
  const state = go(snap('x', { agents: [agent('a', { runId: 'x:ghost', taskId: 'y:ghost' })], needs: [{ id: 'x:n', title: 'N', agentId: 'x:ghost' }] }));
  assert.deepEqual([state.agents[0].runId, state.agents[0].taskId, state.needs[0].agentId], [null, null, null]);
});

test('a link to another source is kept', () => {
  const state = go(snap('x', { agents: [agent('a', { taskId: 'y:p:1' })] }),
    snap('y', { plans: [{ id: 'y:p', title: 'P' }], tasks: [{ id: 'y:p:1', planId: 'y:p', title: 'T', done: false }] }));
  assert.equal(state.agents[0].taskId, 'y:p:1');
});

test('a source in error keeps its results but shows nobody at work', () => {
  const data = { agents: [agent('a'), agent('b')], attempts: [attempt(1, 'a', ago(9), ago(1)), attempt(2, 'b', ago(9), ago(8), done(ago(8)))] };
  const state = go(snap('x', data, { status: 'error', error: 'disk' }));
  assert.deepEqual(state.agents.map((a) => a.state), ['unknown', 'done']);
});

// Plans

const plan = (place) => ({ id: 'y:p', title: 'P', place });
const task = (n, isDone, place) => ({ id: `y:p:${n}`, planId: 'y:p', title: `T${n}`, done: isDone, place });

test('a task in three worktrees counts once', () => {
  const state = go(snap('y', { plans: [plan('main'), plan('w1'), plan('w2')], tasks: [
    task(1, true, 'main'), task(1, true, 'w1'), task(1, true, 'w2'),
    task(2, false, 'main'), task(2, true, 'w1'), task(2, false, 'w2'),
    task(10, false, 'main'),
  ] }));
  assert.deepEqual(state.plans, [{ id: 'y:p', title: 'P', places: ['main', 'w1', 'w2'], done: 2, total: 3 }]);
  assert.deepEqual(state.tasks.map((t) => [t.id, t.done, t.doneIn, t.openIn]), [
    ['y:p:1', true, ['main', 'w1', 'w2'], []],
    ['y:p:2', true, ['w1'], ['main', 'w2']],
    ['y:p:10', false, [], ['main']],
  ]);
});

test('a tick in another place counts for the same title only', () => {
  const titled = (title, isDone, place) => ({ ...task(1, isDone, place), title });
  const of = (...tasks) => {
    const state = go(snap('y', { plans: [plan('main'), plan('w1')], tasks }));
    return [state.tasks.map((t) => [t.title, t.done, t.doneIn]), state.plans[0].done, state.sources[0].skipped];
  };
  assert.deepEqual(of(titled('Check the lamps', false, 'main'), titled('Draw the pier', true, 'w1')), [[['Check the lamps', false, []]], 0, 1]);
  assert.deepEqual(of(titled('Check the lamps', true, 'main'), titled('Old words', false, 'w1')), [[['Check the lamps', true, ['main']]], 1, 0]);
  assert.deepEqual(of(titled('Check  the lamps ', false, 'main'), titled('Check the lamps', true, 'w1')), [[['Check  the lamps ', true, ['w1']]], 1, 0]);
});

test('ticked and open in the same place is open', () => {
  const state = go(snap('y', { plans: [plan('main')], tasks: [task(1, true, 'main'), task(1, false, 'main')] }));
  assert.deepEqual([state.tasks[0].done, state.tasks[0].doneIn, state.tasks[0].openIn], [false, [], ['main']]);
});

test('a task told without a place', () => {
  const state = go(snap('y', { plans: [plan(null)], tasks: [task(1, true, null)] }));
  assert.deepEqual([state.tasks[0].done, state.tasks[0].doneIn, state.plans[0].places], [true, [], []]);
});

// Interruptions

test('stops within the same second are one interruption', () => {
  const t = ago(9);
  const state = go(snap('x', { agents: ['a', 'b', 'c', 'd'].map((n) => agent(n)), attempts: [
    attempt(1, 'a', ago(20), t, stopped(t + 900, null)),
    attempt(2, 'b', ago(20), t, stopped(t + 1100, 'stopped by a person')),
    attempt(3, 'c', ago(20), t, stopped(t + 2500, null)),
    attempt(4, 'd', ago(20), t, done(t)),
  ] }));
  assert.deepEqual(state.interruptions, [
    { id: 'stop:x:t1', at: t + 900, attemptIds: ['x:t1', 'x:t2'], causes: ['stopped by a person'] },
    { id: 'stop:x:t3', at: t + 2500, attemptIds: ['x:t3'], causes: [] },
  ]);
});

test('a restart is not an interruption line: its moment is not known', () => {
  const state = go(snap('x', { agents: [agent('a')], attempts: [attempt(1, 'a', ago(30), ago(20)), attempt(2, 'a', ago(4), ago(1))] }));
  assert.deepEqual(state.interruptions, []);
});

test('a chain of stops a second apart is not stretched into one', () => {
  const t = ago(9);
  const state = go(snap('x', { agents: ['a', 'b', 'c'].map((n) => agent(n)), attempts: [0, 800, 1600].map((d, i) => attempt(i, 'abc'[i], ago(20), t, stopped(t + d))) }));
  assert.deepEqual(state.interruptions.map((i) => i.attemptIds.length), [2, 1]);
});

// Phases

const phases = ['one', 'two', 'three'].map((id) => ({ id, title: id }));
const phased = (list, run = {}) => {
  const state = go(snap('x', {
    runs: [{ id: 'x:r', title: 'R', phases, ...run }],
    agents: list.map(([phaseId], i) => agent(`a${i}`, { runId: 'x:r', phaseId })),
    attempts: list.flatMap(([, kind], i) => ({
      done: [attempt(i, `a${i}`, ago(30), ago(20), done(ago(20)))],
      running: [attempt(i, `a${i}`, ago(30), ago(1))],
      cut: [attempt(i, `a${i}`, ago(30), ago(20), stopped(ago(20)))],
      none: [],
    })[kind]),
  }));
  return [state.runs[0].phases.map((p) => p.state), state.runs[0].phaseId];
};

test('phases: not started', () => assert.deepEqual(phased([]), [['todo', 'todo', 'todo'], 'one']));
test('phases: at work', () => assert.deepEqual(phased([['one', 'done'], ['two', 'running']]), [['idle', 'active', 'todo'], 'two']));
test('phases: all agents done but nothing says the phase is over', () => assert.deepEqual(phased([['one', 'done']]), [['idle', 'todo', 'todo'], 'one']));
test('phases: over when the run is over', () => assert.deepEqual(phased([['one', 'done'], ['two', 'done'], ['three', 'done']], { endedAt: ago(1), outcome: 'completed' }), [['done', 'done', 'done'], null]));
for (const outcome of ['killed', 'failed', null]) test(`phases: a run that ended ${outcome ?? 'without saying how'} finishes none`, () => assert.deepEqual(phased([['one', 'done']], { endedAt: ago(1), outcome }), [['idle', 'todo', 'todo'], null]));
test('phases: between two steps, the last one begun is where it is', () => assert.deepEqual(phased([['one', 'done'], ['two', 'done']]), [['idle', 'idle', 'todo'], 'two']));
test('phases: a cut agent is never a finished phase', () => assert.deepEqual(phased([['one', 'cut'], ['two', 'done']], { endedAt: ago(1), outcome: 'completed' }), [['stopped', 'done', 'todo'], 'one']));
test('phases: work going on wins over an older stop', () => assert.deepEqual(phased([['one', 'cut'], ['two', 'running']]), [['stopped', 'active', 'todo'], 'two']));
test('phases: an agent without attempt is not done', () => assert.deepEqual(phased([['one', 'done'], ['one', 'none'], ['two', 'running']])[0][0], 'stopped'));

test('a run starts with its first attempt when nothing says when', () => {
  const state = go(snap('x', { runs: [{ id: 'x:r', title: 'R' }], agents: [agent('a', { runId: 'x:r' })], attempts: [attempt(1, 'a', ago(9), ago(1))] }));
  assert.equal(state.runs[0].startedAt, ago(9));
});

test('time alone moves an attempt from running to quiet to unknown', () => {
  const s = snap('x', { agents: [agent('a')], attempts: [attempt(1, 'a', ago(9), NOW)] });
  assert.deepEqual([1, 30, 90].map((m) => merge([s], { now: NOW + m * MIN }).agents[0].state), ['running', 'quiet', 'unknown']);
});

test('the limits reach the attempts', () => {
  const s = snap('x', { agents: [agent('a')], attempts: [attempt(1, 'a', ago(9), ago(3))] });
  assert.equal(merge([s], { now: NOW, quietAfter: MIN }).agents[0].state, 'quiet');
});

// What was refused must never leave a green behind

test('a refused newer attempt takes the green from its agent', () => {
  const state = go(snap('x', { agents: [agent('a'), agent('b')], attempts: [
    attempt(1, 'a', ago(30), ago(20), done(ago(20))), { ...attempt(2, 'a', 'soon', ago(1)) },
    attempt(3, 'b', ago(30), ago(20), done(ago(20))),
  ] }));
  assert.deepEqual(state.agents.map((a) => [a.id, a.state]), [['x:a', 'unknown'], ['x:b', 'done']]);
});

test('a refused agent keeps its phase from being done', () => {
  const state = go(snap('x', {
    runs: [{ id: 'x:r', title: 'R', phases, endedAt: ago(1), outcome: 'completed' }],
    agents: [agent('a', { runId: 'x:r', phaseId: 'one' }), { id: 'x:b', runId: 'x:r', phaseId: 'one' }],
    attempts: [attempt(1, 'a', ago(30), ago(20), done(ago(20)))],
  }));
  assert.equal(state.runs[0].phases[0].state, 'idle');
});

test('a refused task still counts in the total of its plan', () => {
  const state = go(snap('y', { plans: [plan('main')], tasks: [task(1, true, 'main'), { ...task(2, 'no', 'main') }] }));
  assert.deepEqual([state.plans[0].done, state.plans[0].total], [1, 2]);
});

test('an attempt under a foreign id still takes the green from its agent', () => {
  const state = go(snap('x', { agents: [agent('a')], attempts: [attempt(1, 'a', ago(30), ago(20), done(ago(20))), { ...attempt(2, 'a', ago(9), ago(8)), id: 'y:t2' }] }));
  assert.equal(state.agents[0].state, 'unknown');
});

test('what one source refuses changes nothing of another', () => {
  const x = snap('x', { agents: [agent('a')], attempts: [attempt(1, 'a', ago(30), ago(20), done(ago(20)))] });
  const y = snap('y', { attempts: [{ id: 'y:t1', agentId: 'x:a', startedAt: 'soon' }] });
  assert.equal(go(x, y).agents[0].state, 'done');
});

test('one attempt told twice keeps the latest sign, whatever the order, and all unread evidence', () => {
  const [old, late] = [attempt(1, 'a', ago(30), ago(20)), attempt(1, 'a', ago(30), ago(8), done(ago(8)))];
  for (const attempts of [[old, late], [late, old]]) {
    assert.equal(go(snap('x', { agents: [agent('a')], attempts })).attempts[0].lastSignAt, ago(8));
    assert.equal(go(snap('x', { agents: [agent('a')], attempts: [{ ...attempts[0], unread: 1 }, attempts[1]] })).agents[0].state, 'unknown');
  }
});

test('a task told by several worktrees keeps its first tick where it is done, its first start, a block; and its project', () => {
  const plan = { id: 'y:p', title: 'P', project: 'crm' };
  const task = (place, done, more) => ({ id: 'y:p:1', planId: 'y:p', title: '1 Draw', done, place, project: 'crm', ...more });
  const state = go(snap('y', { plans: [plan], tasks: [task('a', true, { tickedAt: ago(5), laneAt: ago(40) }), task('b', true, { tickedAt: ago(9) }), task('c', false, { laneAt: ago(50), blocked: 'no key' })] }));
  const [t] = state.tasks;
  assert.deepEqual([t.tickedAt, t.laneAt, t.blocked, t.project, state.plans[0].project], [ago(9), ago(50), 'no key', 'crm', 'crm']);
  // Not known: left out, as before projects.
  const plain = go(snap('y', { plans: [{ id: 'y:p', title: 'P' }], tasks: [{ id: 'y:p:1', planId: 'y:p', title: 'T', done: false }] }));
  assert.deepEqual(Object.keys(plain.tasks[0]).sort(), ['doneIn', 'done', 'id', 'openIn', 'planId', 'title'].sort());
  assert.equal('project' in plain.plans[0], false);
});
