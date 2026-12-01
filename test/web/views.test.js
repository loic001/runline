import test from 'node:test';
import assert from 'node:assert/strict';
import { demoState } from '../../src/demo/index.js';
import { boardOf } from '../../src/web/model/board.js';
import { place, windowOf } from '../../src/web/model/layout.js';
import { agentView } from '../../src/web/views/agent.js';
import { header } from '../../src/web/views/header.js';
import { liveList } from '../../src/web/views/live.js';
import { needsList } from '../../src/web/views/needs.js';
import { planGrid, planView } from '../../src/web/views/plans.js';
import { runStrips } from '../../src/web/views/runs.js';
import { timeline } from '../../src/web/views/timeline.js';
import { findAll, textOf } from './fake-dom.js';

const NOW = 1_800_000_000_000;
const demo = await demoState(NOW);
const board = boardOf(demo);
const calls = [];
const act = new Proxy({}, { get: (_, name) => (...args) => calls.push([name, ...args]) });
const win = windowOf({ span: null, end: null }, { now: NOW, first: NOW - 4 * 3_600_000 });
const placed = board.lanes.map((lane) => ({ ...lane, ...place(lane.bars, win, 1000, (t) => t.length * 6) }));
const drawn = (more) => timeline({ board, lanes: placed, hiddenLanes: 0, win, width: 1000, ticks: [], marks: [], now: NOW, view: { span: null, end: null }, filter: { text: '', looks: [], run: null }, selected: null, pick: null, pending: [], act, ...more });
const buttons = (v, text) => findAll(v, (n) => n.tag === 'button' && textOf(n).includes(text));

test('header: reading, stopped, locked', () => {
  const say = (status) => textOf(header({ title: 'harbour', status, readAt: NOW, now: NOW, bad: [] }));
  assert.match(say('live'), /harbour.*Read at/);
  assert.match(say('late'), /Reading stopped/);
  assert.match(say('locked'), /address printed in the terminal/);
});

test('at work: nobody is said in words', () => {
  assert.match(textOf(liveList({ live: [], now: NOW, status: 'live', act })), /No agent at work/);
  assert.match(textOf(liveList({ live: [], now: NOW, status: 'late', act })), /not known/);
  const full = liveList({ live: board.live, now: NOW, status: 'live', act });
  assert.match(textOf(full), /3 agents live.*no sign for 12 min/s);
  buttons(full, 'assemble')[0].props.onclick({});
  assert.equal(calls.pop()[0], 'select');
});

test('needs: nothing waits, or each with its agent', () => {
  assert.match(textOf(needsList({ needs: [], now: NOW, act })), /Nothing/);
  assert.match(textOf(needsList({ needs: board.needs, now: NOW, act })), /Choose the sound.*tide alerts.*47 min/s);
});

test('strips: the step in progress is marked for screen readers too', () => {
  const v = runStrips({ runs: board.runs, filter: { run: null }, act });
  assert.equal(findAll(v, (n) => n.props['aria-current'] === 'step').length, 2);
});

test('each bar says who, its state and exact times without its colour', () => {
  const bars = findAll(drawn(), (n) => n.props['data-bar']);
  assert.equal(bars.length, demo.attempts.length);
  const cut = bars.find((b) => b.props['aria-label'].startsWith('tide store, attempt 1 of 2'));
  assert.match(cut.props['aria-label'], /cut.*\d\d:\d\d:\d\d to \d\d:\d\d:\d\d, 13 min/);
});

test('one bar only is in the tab order; arrows do the rest', () => {
  assert.equal(findAll(drawn(), (n) => n.props['data-bar'] && n.props.tabindex === 0).length, 1);
  const selected = demo.attempts[3].id;
  const v = drawn({ selected });
  const bar = findAll(v, (n) => n.props['data-bar'] === selected)[0];
  assert.deepEqual([bar.props.tabindex, bar.props['aria-pressed']], [0, 'true']);
});

test('an empty timeline says why and what to do', () => {
  const none = { ...board, bars: [], lanes: [], counts: Object.fromEntries(Object.keys(board.counts).map((k) => [k, 0])) };
  const empty = (more) => textOf(drawn({ board: none, lanes: [], ...more }));
  assert.match(empty({ pending: ['claude'] }), /Reading/);
  assert.match(empty(), /No agent has worked/);
  assert.match(textOf(drawn({ board, lanes: [], filter: { text: 'zz', looks: [], run: null }, matches: 0 })), /Nothing matches.*Clear/s);
  assert.match(textOf(drawn({ lanes: [], hiddenLanes: 4 })), /Nothing in this period/);
  assert.match(textOf(drawn({ hiddenLanes: 2 })), /2 lanes have nothing in this period/);
});

test('plans: each opens; tasks say where they are done and where not', () => {
  assert.match(textOf(planGrid({ plans: board.plans, act })), /Tide tables.*2 of 5/s);
  const plan = board.plans.find((p) => p.title === 'Tide tables');
  assert.match(textOf(planView({ plan, state: demo, board, act })), /Seven days of tides.*not yet in map/s);
});

const open = (label, log, more) => {
  const agent = demo.agents.find((a) => a.label === label);
  const attempts = demo.attempts.filter((t) => t.agentId === agent.id);
  return agentView({ detail: { status: 'ok', agentId: agent.id, attemptId: attempts.at(-1).id, agent, attempts, log, opened: {}, ...more }, state: demo, board, now: NOW, stale: false, logFilter: 'all', act });
};
const log = { status: 'ok', available: true, entries: [{ id: 'd:1', at: NOW, tool: 'Shell', title: 'Run the tests', durationMs: 4200, ok: false, more: true }], earlier: null, skipped: 0 };

test('an agent: asked, result, interruptions, files, activity', () => {
  const text = textOf(open('tide store', log));
  for (const part of [/Store seven days/, /All points are built/, /cut, stopped by a person/, /src\/tides\/store.js/, /Run the tests/, /failed/]) assert.match(text, part);
});

test('what it does now is told only for a live agent', () => {
  assert.match(textOf(open('tide chart', log)), /Doing now.*Run the chart tests/s);
  assert.doesNotMatch(textOf(open('tide store', log)), /Doing now/);
});

test('a log that is missing, empty or unreadable is said', () => {
  assert.match(textOf(open('assemble', { ...log, available: false, entries: [] })), /keeps no log/);
  assert.match(textOf(open('assemble', { ...log, entries: [] })), /Nothing recorded yet/);
  assert.match(textOf(open('assemble', { ...log, status: 'error', entries: [] })), /could not be read/);
  assert.match(textOf(open('assemble', { ...log, skipped: 3 })), /3 lines? could not be shown/);
});

test('an opened entry shows its command and output, said to be redacted', () => {
  const text = textOf(open('assemble', log, { opened: { 'd:1': { status: 'ok', input: 'npm test', output: '24 passed' } } }));
  assert.match(text, /npm test.*24 passed/s);
  assert.match(text, /[Ss]ecrets are hidden as far as they are recognised/);
});

test('an agent that is gone', () => {
  assert.match(textOf(agentView({ detail: { status: 'gone' }, state: demo, board, now: NOW, act })), /no longer/);
});

test('stopped before anything was read', () => {
  const text = textOf(header({ title: null, status: 'lost', readAt: null, now: NOW, bad: [] }));
  assert.match(text, /Reading stopped\. Trying again/);
});
