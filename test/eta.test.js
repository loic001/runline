import test from 'node:test';
import assert from 'node:assert/strict';
import { ETA, confidence, durationsOf, estimate, forecast, isGap, quantile, random, simulate, throughput, trimmed, waitsFor } from '../src/core/eta.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
const NOW = 1_800_000_000_000;
const task = (id, more = {}) => ({ id: `openspec:p:${id}`, planId: 'openspec:p', title: `Task ${id}`, done: false, tickedAt: null, ...more });

test('a duration runs from the first sign of an agent of the task to its tick', () => {
  const tasks = [
    task('1', { done: true, tickedAt: NOW - 10 * MIN }),
    task('2', { done: true, tickedAt: NOW - 5 * MIN, laneAt: NOW - 35 * MIN }), // the lane file only
    task('3', { done: true, tickedAt: null }), // ticked, not committed: no end
    task('4', { done: false }), // open
    task('5', { done: true, tickedAt: NOW - 50 * MIN }), // nobody known to start it
    task('6', { done: true, tickedAt: NOW - 60 * MIN }), // its only agent began after the tick
  ];
  const agents = [
    { taskId: 'openspec:p:1', startedAt: NOW - 40 * MIN },
    { taskId: 'openspec:p:1', startedAt: NOW - 30 * MIN }, // a second try: the first sign counts
    { taskId: 'openspec:p:1', startedAt: NOW - 2 * MIN }, // after the tick, a fix: not the start
    { taskId: 'openspec:p:3', startedAt: NOW - 20 * MIN },
    { taskId: 'openspec:p:4', startedAt: NOW - 20 * MIN },
    { taskId: 'openspec:p:6', startedAt: NOW - 30 * MIN },
    { taskId: null, startedAt: NOW - 90 * MIN },
  ];
  assert.deepEqual(durationsOf({ tasks, agents }).map((d) => [d.taskId, d.ms / MIN]), [['openspec:p:1', 30], ['openspec:p:2', 30]]);
});

test('from 20 durations on, those above the 95th percentile are dropped and counted', () => {
  const few = [5, 1, 900, 3];
  assert.deepEqual(trimmed(few), { kept: [1, 3, 5, 900], dropped: 0, above: null });
  const many = [...Array.from({ length: 19 }, (_, i) => (i + 1) * MIN), 500 * MIN];
  const { kept, dropped, above } = trimmed(many);
  assert.equal(dropped, 1);
  assert.equal(above, 19 * MIN);
  assert.equal(Math.max(...kept), 19 * MIN);
  assert.equal(quantile([1, 2, 3, 4], 0.5), 2);
  assert.equal(quantile([], 0.5), null);
});

test('throughput: ticks per hour over six hours, the last hours weigh more', () => {
  // 6 ticks in the last hour, none before: (6 * 6) / (6+5+4+3+2+1) = 36 / 21
  const recent = Array.from({ length: 6 }, (_, i) => NOW - i * 5 * MIN);
  assert.equal(throughput(recent, NOW).perHour.toFixed(3), (36 / 21).toFixed(3));
  // The same six ticks five hours ago weigh one each.
  const old = recent.map((at) => at - 5 * HOUR);
  assert.equal(throughput(old, NOW).perHour.toFixed(3), (6 / 21).toFixed(3));
  // Seven hours ago is outside the window; a tick in the future too.
  assert.deepEqual(throughput([NOW - 7 * HOUR, NOW + MIN], NOW), { perHour: 0, ticked: 0 });
  assert.equal(throughput([...recent, ...old], NOW).ticked, 12);
});

test('waits for a person: named in the title or blocked in a lane file', () => {
  const says = (title, more = {}, people) => waitsFor({ title, ...more }, people);
  assert.equal(says('2.4 A person signs the labels'), 'asks a person');
  assert.equal(says('3.1 Loïc chooses the price'), 'names Loïc');
  assert.equal(says('3.2 Record the decision on refunds'), 'needs a decision');
  assert.equal(says('3.3 Get the signature of the bank'), 'needs a signature');
  assert.equal(says('3.4 Approval of the legal text'), 'needs an approval');
  assert.equal(says('3.5 Wait for the go from JB'), 'needs an approval');
  assert.equal(says('3.6 Dali reviews the migration', {}, ['Dali']), 'names Dali');
  assert.equal(says('4.1 Store the tides', { blocked: 'needs a key' }), 'blocked in its lane file: needs a key');
  for (const title of ['1.1 Sign in with a passkey', '1.2 Design the signal page', '1.3 Write the decoder', '1.4 Add the sign-up form', 'Daliance']) {
    assert.equal(says(title, {}, ['Dali']), null, title);
  }
  assert.ok(isGap({ id: 'openspec:p:not-read' }) && isGap({ id: 'openspec:p:shut' }) && !isGap({ id: 'openspec:p:1.2' }));
});

test('the random draws are the same for the same seed', () => {
  const a = random(7);
  const b = random(7);
  const c = random(8);
  const draws = (r) => Array.from({ length: 5 }, r);
  const first = draws(a);
  assert.deepEqual(first, draws(b));
  assert.notDeepEqual(first, draws(c));
  assert.ok(first.every((x) => x >= 0 && x < 1));
});

test('Monte Carlo: tasks shared between the lanes, P50 and P90, the same with a seed', () => {
  // All the same length: no doubt. Six tasks of 10 min on three lanes end after 20 min.
  assert.deepEqual(simulate([10 * MIN], 6, 3), { p50: 20 * MIN, p90: 20 * MIN });
  // More lanes than tasks: one task each.
  assert.deepEqual(simulate([10 * MIN], 2, 5), { p50: 10 * MIN, p90: 10 * MIN });
  assert.deepEqual(simulate([10 * MIN], 0, 5), { p50: 0, p90: 0 });
  const pool = [5, 10, 20, 60].map((m) => m * MIN);
  const once = simulate(pool, 12, 2, { seed: 3 });
  assert.deepEqual(simulate(pool, 12, 2, { seed: 3 }), once);
  assert.ok(once.p50 <= once.p90);
  // Twelve tasks of 5 to 60 min, averaging 23.75, on two lanes: about 142 min.
  assert.ok(once.p50 > 100 * MIN && once.p50 < 190 * MIN, String(once.p50 / MIN));
  assert.ok(once.p90 < 12 * 60 * MIN);
});

test('confidence: low under 10, medium under 30, high above', () => {
  assert.deepEqual([3, 9, 10, 29, 30, 100].map(confidence), ['low', 'low', 'medium', 'medium', 'high', 'high']);
});

const pool = (name, minutes) => ({ name, durations: minutes.map((m) => m * MIN) });

test('no estimate with fewer than three durations', () => {
  const tasks = [task('1'), task('2'), task('3', { done: true })];
  const got = estimate({ tasks, pools: [pool('this plan', [10, 20])], lanes: 2, now: NOW });
  assert.equal(got.eta, null);
  assert.equal(got.says, 'not enough finished tasks yet');
  assert.deepEqual([got.done, got.total, got.remaining], [1, 3, 2]);
});

test('the pool: the plan from 8 durations, else the project, else all from 3', () => {
  const tasks = [task('1'), task('2')];
  const own = pool('this plan', [10, 10, 10]);
  const project = pool('its project', Array(9).fill(30));
  const all = pool('all projects', Array(40).fill(60));
  const go = (pools) => estimate({ tasks, pools, lanes: 1, now: NOW });
  assert.equal(go([pool('this plan', Array(8).fill(10)), project, all]).eta.pool, 'this plan');
  const fromProject = go([own, project, all]);
  assert.deepEqual([fromProject.eta.pool, fromProject.eta.basedOn, fromProject.eta.p50 / MIN, fromProject.eta.confidence], ['its project', 9, 60, 'low']);
  assert.ok(fromProject.limits.includes('durations of its project: fewer than 8 of its own'));
  assert.equal(go([own, pool('its project', [1]), all]).eta.pool, 'all projects');
  // Few everywhere: the widest pool with three.
  assert.equal(go([pool('this plan', [5]), pool('its project', [5, 5, 5, 5]), pool('all projects', [5, 5, 5, 5, 5])]).eta.basedOn, 5);
});

test('tasks that wait for a person are listed apart and never in the estimate', () => {
  const tasks = [task('1'), task('2', { title: '2 A person signs' }), task('3', { blocked: 'needs a key' }), task('not-read', { title: 'OpenSpec counts 1 of 4 done' })];
  const got = estimate({ tasks, pools: [pool('this plan', [10, 10, 10])], lanes: 0, now: NOW });
  assert.deepEqual(got.waiting.map((w) => [w.task.id, w.why]), [['openspec:p:2', 'asks a person'], ['openspec:p:3', 'blocked in its lane file: needs a key']]);
  assert.deepEqual([got.total, got.open, got.remaining, got.gaps], [3, 3, 1, 1]);
  assert.equal(got.eta.p50, 10 * MIN);
  assert.equal(got.eta.p50At, NOW + 10 * MIN);
  assert.deepEqual(got.limits, ['2 tasks wait for a person, not counted', 'a part of the tasks cannot be read', 'nobody at work on it now: counted as one agent']);
  const only = estimate({ tasks: [task('2', { title: 'Loïc decides' })], pools: [pool('this plan', [10, 10, 10])], lanes: 1, now: NOW });
  assert.deepEqual([only.eta, only.says], [null, 'nothing left for agents']);
});

test('outliers dropped are said', () => {
  const durations = [...Array(19).fill(10), 900];
  const got = estimate({ tasks: [task('1')], pools: [pool('this plan', durations)], lanes: 1, now: NOW });
  assert.deepEqual([got.eta.basedOn, got.eta.dropped, got.eta.p90 / MIN], [19, 1, 10]);
  assert.ok(got.limits.includes('1 longest duration dropped (above 10 min)'));
});

test('forecast: per plan, per project and for all, on the agents at work now', () => {
  const t = (project, plan, id, more) => ({ id: `openspec-${project}:${plan}:${id}`, planId: `openspec-${project}:${plan}`, title: id, done: false, tickedAt: null, project, ...more });
  const finished = (project, plan, n, minutes) => Array.from({ length: n }, (_, i) => t(project, plan, `d${i}`, { done: true, tickedAt: NOW - HOUR + i * MIN }));
  const tasks = [...finished('crm', 'a', 8, 20), t('crm', 'a', 'o1'), t('crm', 'a', 'o2'), t('crm', 'b', 'o1'), t('ops', 'c', 'o1'), t('ops', 'c', 'o2', { title: 'A person signs' })];
  const agents = [
    ...tasks.filter((x) => x.done).map((x) => ({ id: `claude-crm:${x.id}`, taskId: x.id, startedAt: x.tickedAt - 20 * MIN, state: 'done', project: 'crm' })),
    { id: 'claude-crm:w', taskId: 'openspec-crm:a:o1', startedAt: NOW - MIN, state: 'running', project: 'crm' },
    { id: 'claude-ops:w', taskId: null, startedAt: NOW - MIN, state: 'running', project: 'ops' },
  ];
  const plans = ['a', 'b'].map((p) => ({ id: `openspec-crm:${p}`, title: p, project: 'crm' })).concat({ id: 'openspec-ops:c', title: 'c', project: 'ops' });
  const got = forecast({ now: NOW, sources: [], tasks, agents, plans });
  const a = got.plans.get('openspec-crm:a');
  assert.deepEqual([a.eta.pool, a.eta.basedOn, a.eta.p50 / MIN, a.eta.lanes, a.lanes], ['this plan', 8, 40, 1, 1]);
  const b = got.plans.get('openspec-crm:b');
  assert.deepEqual([b.eta.pool, b.eta.p50 / MIN], ['its project', 20]);
  const ops = got.projects.get('ops');
  // The agent of ops is on no task: not a lane, and said.
  assert.deepEqual([ops.eta.pool, ops.remaining, ops.waiting.length, ops.lanes], ['all projects', 1, 1, 0]);
  assert.ok(ops.limits.includes('1 agent at work on no task, not counted'));
  assert.deepEqual([got.all.remaining, got.all.lanes, got.all.eta.basedOn, got.all.pace.ticked], [4, 1, 8, 8]);
  // The same state gives the same answer.
  assert.deepEqual(forecast({ now: NOW, sources: [], tasks, agents, plans }).all.eta, got.all.eta);
  assert.equal(ETA.runs, 1000);
});

test('a finished task that waited for a person is not a duration, and is said', () => {
  const tasks = [
    ...['1', '2', '3'].map((id) => task(id, { done: true, tickedAt: NOW - HOUR + 10 * MIN, laneAt: NOW - HOUR })),
    task('4', { title: '4 Loïc signs off the copy', done: true, tickedAt: NOW, laneAt: NOW - 72 * HOUR }),
    task('5', { done: true, tickedAt: NOW, laneAt: NOW - 72 * HOUR, blocked: 'waits for the bank' }),
    task('6'),
  ];
  assert.deepEqual(durationsOf({ tasks, agents: [] }).map((d) => d.ms / MIN), [10, 10, 10]);
  const got = forecast({ now: NOW, sources: [], tasks, agents: [], plans: [{ id: 'openspec:p', title: 'p' }] }).plans.get('openspec:p');
  assert.deepEqual([got.eta.p50 / MIN, got.eta.p90 / MIN], [10, 10]);
  assert.ok(got.limits.includes('2 finished tasks waited for a person: their durations are left out'), got.limits.join(' | '));
});

test('a plan whose tasks cannot be read is never all done', () => {
  const shut = estimate({ tasks: [task('shut', { title: 'Its tasks cannot be read' })], pools: [pool('this plan', [10, 10, 10])], lanes: 0, now: NOW });
  assert.equal(shut.says, 'its tasks cannot be read');
  const part = estimate({ tasks: [task('1', { done: true }), task('not-read')], pools: [pool('this plan', [10, 10, 10])], lanes: 0, now: NOW });
  assert.equal(part.says, 'done as far as can be read');
  assert.equal(estimate({ tasks: [task('1', { done: true })], pools: [], lanes: 0, now: NOW }).says, 'all done');
});

test('agents at work: one lane per task at work, the same way for a plan, its project and all', () => {
  const tasks = [
    ...Array.from({ length: 3 }, (_, i) => task(`d${i}`, { done: true, tickedAt: NOW - HOUR, laneAt: NOW - HOUR - 30 * MIN, project: 'crm' })),
    ...['1', '2', '3', '4'].map((id) => task(id, { project: 'crm' })),
  ];
  const agents = [
    { id: 'a', taskId: 'openspec:p:1', startedAt: NOW - MIN, state: 'running', project: 'crm' },
    { id: 'b', taskId: 'openspec:p:1', startedAt: NOW - MIN, state: 'running', project: 'crm' }, // a reviewer of the same task
    ...['c', 'd', 'e'].map((id) => ({ id, taskId: null, startedAt: NOW - MIN, state: 'running', project: 'crm' })),
  ];
  const got = forecast({ now: NOW, sources: [], tasks, agents, plans: [{ id: 'openspec:p', title: 'p', project: 'crm' }] });
  const plan = got.plans.get('openspec:p');
  const project = got.projects.get('crm');
  assert.deepEqual([plan.lanes, project.lanes, got.all.lanes], [1, 1, 1]);
  assert.equal(project.eta.p50, plan.eta.p50);
  assert.ok(project.limits.includes('3 agents at work on no task, not counted'), project.limits.join(' | '));
  assert.ok(!plan.limits.some((l) => l.includes('on no task')));
});

test('a source not read is said: its project is never all done, and the count says what is missing', () => {
  const sources = [{ id: 'openspec-crm', label: 'OpenSpec', status: 'error', error: 'no answer after 120 s', readAt: NOW, project: 'crm' }];
  const got = forecast({ now: NOW, sources, tasks: [], agents: [], plans: [] });
  const crm = got.projects.get('crm');
  assert.deepEqual([crm.says, crm.limits], ['its tasks cannot be read', ['1 source not read: its tasks are missing']]);
  assert.equal(got.all.says, 'its tasks cannot be read');
  assert.equal(forecast({ now: NOW, sources: [], tasks: [], agents: [], plans: [] }).all.says, 'all done');
});
