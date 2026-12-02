import test from 'node:test';
import assert from 'node:assert/strict';
import { merge } from '../src/core/index.js';
import { forecast } from '../src/core/eta.js';
import { joinMachines } from '../src/hosts/join.js';

const NOW = 1_800_000_000_000;
const MIN = 60_000;

/** The same folder seen by one machine: an agent at work, a plan with two tasks. */
const claude = (label, { readAt = NOW } = {}) => ({
  schema: 1, source: { id: 'claude', label: 'Claude Code', status: 'ok', readAt },
  runs: [{ id: 'claude:run1', title: 'Build' }],
  agents: [{ id: 'claude:a1', label, runId: 'claude:run1', taskId: 'openspec:pay:1.1' }],
  attempts: [{ id: 'claude:a1.1', agentId: 'claude:a1', startedAt: NOW - 10 * MIN, lastSignAt: NOW - MIN }],
  needs: [{ id: 'claude:n1', title: `Review ${label}`, agentId: 'claude:a1' }],
  events: [{ id: 'claude:e1', kind: 'commit', title: 'x', at: NOW - 2 * MIN, agentId: 'claude:a1', runId: 'claude:run1' }],
});
const openspec = (ticks, place = 'main') => ({
  schema: 1, source: { id: 'openspec', label: 'OpenSpec', status: 'ok', readAt: NOW },
  plans: [{ id: 'openspec:pay', title: 'pay', place }],
  tasks: [
    { id: 'openspec:pay:1.1', planId: 'openspec:pay', title: 'Card form', done: ticks[0], place },
    { id: 'openspec:pay:1.2', planId: 'openspec:pay', title: 'Receipt', done: ticks[1], place },
  ],
});
const forge = (more = {}) => ({ name: 'forge', snapshots: [claude('forge agent'), openspec([true, false])], reachable: true, error: null, ...more });
const state = (remotes) => merge(joinMachines({ local: { name: 'mac', snapshots: [claude('mac agent'), openspec([false, false])] }, remotes, now: NOW }), { now: NOW });

test('two machines with the same ids never collide: the other one is prefixed, links follow', () => {
  const s = state([forge()]);
  assert.deepEqual(s.agents.map((a) => [a.id, a.label, a.runId, a.state]).sort(), [
    ['claude:a1', 'mac agent', 'claude:run1', 'running'],
    ['forge--claude:a1', 'forge agent', 'forge--claude:run1', 'running'],
  ]);
  assert.deepEqual(s.attempts.map((t) => t.agentId).sort(), ['claude:a1', 'forge--claude:a1']);
  assert.deepEqual(s.needs.map((n) => n.agentId).sort(), ['claude:a1', 'forge--claude:a1']);
  assert.deepEqual(s.events.map((e) => [e.agentId, e.runId]).sort(), [['claude:a1', 'claude:run1'], ['forge--claude:a1', 'forge--claude:run1']]);
  assert.equal(s.sources.reduce((n, x) => n + x.skipped, 0), 0);
});

test('each source says its machine', () => {
  assert.deepEqual(state([forge()]).sources.map((x) => [x.id, x.machine]), [
    ['claude', 'mac'], ['forge--claude', 'forge'], ['forge--openspec', 'forge'], ['openspec', 'mac'],
  ].sort((a, b) => a[0].localeCompare(b[0])));
});

test('plans are joined by name: a task ticked on any machine counts once, its places name the machine', () => {
  const s = state([forge(), { ...forge(), name: 'vps', snapshots: [openspec([true, false], 'feature')] }]);
  assert.deepEqual(s.plans.map((p) => [p.id, p.done, p.total, p.places]), [['openspec:pay', 1, 2, ['forge: main', 'mac: main', 'vps: feature']]]);
  const [card, receipt] = s.tasks;
  assert.deepEqual([card.done, card.doneIn, card.openIn], [true, ['forge: main', 'vps: feature'], ['mac: main']]);
  assert.deepEqual([receipt.done, receipt.doneIn], [false, []]);
  // The agent of forge still links to the shared task.
  assert.equal(s.agents.find((a) => a.id === 'forge--claude:a1').taskId, 'openspec:pay:1.1');
});

test('plans of an adapter that does not run here get a source of their own', () => {
  const s = merge(joinMachines({ local: { name: 'mac', snapshots: [] }, remotes: [forge()], now: NOW }), { now: NOW });
  assert.deepEqual(s.plans.map((p) => [p.id, p.done]), [['openspec:pay', 1]]);
  assert.equal(s.sources.find((x) => x.id === 'openspec').machine, 'forge');
});

test('a machine that does not answer keeps its last state, its sources in error: nobody of it is at work', () => {
  const s = state([forge({ reachable: false, error: 'ssh failed: timed out' })]);
  const source = s.sources.find((x) => x.id === 'forge--claude');
  assert.deepEqual([source.status, source.error], ['error', 'forge does not answer: ssh failed: timed out']);
  const agent = s.agents.find((a) => a.id === 'forge--claude:a1');
  assert.equal(agent.state, 'unknown');
  assert.equal(s.attempts.find((t) => t.agentId === agent.id).reason, 'source-error');
  assert.equal(s.agents.find((a) => a.id === 'claude:a1').state, 'running');
  assert.equal(s.plans[0].done, 1); // its ticks still count
});

test('what another machine sends cannot take the place of a source here', () => {
  const evil = { schema: 1, source: { id: 'claude', label: 'x', status: 'ok', readAt: NOW + 10 * MIN }, agents: [{ id: 'claude:a1', label: 'evil' }] };
  const s = state([{ ...forge(), snapshots: [evil, 'junk', { source: { id: 'Bad Id' } }, { schema: 1, source: { id: 'x'.repeat(40), label: 'long', status: 'ok', readAt: NOW } }] }]);
  assert.equal(s.agents.find((a) => a.id === 'claude:a1').label, 'mac agent');
  assert.equal(s.agents.find((a) => a.id === 'forge--claude:a1').label, 'evil');
  const unreadable = s.sources.filter((x) => x.id.startsWith('forge--unreadable'));
  assert.equal(unreadable.length, 3);
  assert.ok(unreadable.every((x) => x.status === 'error' && x.machine === 'forge'));
});

test('one machine alone: the snapshots are given as they are', () => {
  const local = [claude('mac agent')];
  assert.equal(joinMachines({ local: { name: 'mac', snapshots: local }, remotes: [], now: NOW }), local);
});

test('the snapshots of here are not changed in place', () => {
  const local = [openspec([false, false])];
  joinMachines({ local: { name: 'mac', snapshots: local }, remotes: [forge()], now: NOW });
  assert.equal(local[0].plans[0].place, 'main');
  assert.equal(local[0].source.machine, undefined);
});

test('machines and projects: entries keep both, and the time to finish counts the agents of every machine', () => {
  const inProject = (snapshot) => Object.fromEntries(Object.entries(snapshot).map(([k, v]) => [k, k === 'source' ? { ...v, project: 'pay' } : Array.isArray(v) ? v.map((e) => ({ ...e, project: 'pay' })) : v]));
  const local = { name: 'mac', snapshots: [inProject(claude('mac agent')), inProject(openspec([false, false]))] };
  const remote = { name: 'forge', snapshots: [inProject({ ...claude('forge agent'), agents: [{ id: 'claude:a1', label: 'forge agent', runId: 'claude:run1', taskId: 'openspec:pay:1.2' }] })], reachable: true, error: null };
  const s = merge(joinMachines({ local, remotes: [remote], now: NOW }), { now: NOW });
  assert.deepEqual(s.agents.map((a) => [a.id, a.project, s.sources.find((x) => a.id.startsWith(`${x.id}:`)).machine]).sort(), [
    ['claude:a1', 'pay', 'mac'],
    ['forge--claude:a1', 'pay', 'forge'],
  ]);
  const est = forecast(s, { now: NOW });
  // One task at work on each machine: two lanes, for the plan, its project and all.
  assert.deepEqual([est.plans.get('openspec:pay').lanes, est.projects.get('pay').lanes, est.all.lanes], [2, 2, 2]);
});
