import test from 'node:test';
import assert from 'node:assert/strict';
import { demoMachinesState, demoState } from '../../src/demo/index.js';
import { createActions } from '../../src/web/actions.js';
import { attachKeys } from '../../src/web/keys.js';
import { createStore } from '../../src/web/lib/store.js';
import { boardOf } from '../../src/web/model/board.js';
import { NO_FILTER, filterBars, machineOfSource } from '../../src/web/model/lanes.js';
import { machinesOf, size } from '../../src/web/model/machines.js';
import { place, windowOf } from '../../src/web/model/layout.js';
import { liveList } from '../../src/web/views/live.js';
import { machineChip, machineList, machineView } from '../../src/web/views/machines.js';
import { needsList } from '../../src/web/views/needs.js';
import { stoppedList } from '../../src/web/views/stopped.js';
import { timeline } from '../../src/web/views/timeline.js';
import { findAll, textOf } from './fake-dom.js';

const NOW = 1_800_000_000_000;
const state = await demoMachinesState(NOW);
const board = boardOf(state);
const machines = machinesOf(state, board.bars);
const calls = [];
const act = new Proxy({}, { get: (_, name) => (...args) => calls.push([name, ...args]) });
const byName = (name) => machines.list.find((m) => m.name === name);
const buttons = (v, text) => findAll(v, (n) => n.tag === 'button' && textOf(n).includes(text));
const chips = (v) => findAll(v, (n) => n.props.class === 'mchip').map(textOf);

test('every agent carries its machine; the machines keep the order of the file', () => {
  assert.deepEqual(machines.list.map((m) => [m.name, m.look]), [['alpha', 'busy'], ['beta', 'ok'], ['laptop', 'unreachable']]);
  assert.deepEqual(new Set(board.bars.map((b) => b.machine)), new Set(['alpha', 'beta']));
  assert.deepEqual(board.bars.filter((b) => b.machine === 'beta').map((b) => b.label).sort(), ['curve fit', 'e2e suite', 'load test']);
  assert.deepEqual([byName('beta').working, byName('beta').quiet, byName('alpha').working, byName('alpha').quiet], [1, 1, 2, 1]);
  assert.equal(machineOfSource(state)('beta--demo-agents:x'), 'beta');
  assert.equal(machineOfSource({ sources: [], machines: [] })('claude:x'), null);
});

test('the list: a row per machine with its state, CPU, load and agents; where to send the next task', () => {
  const v = machineList({ machines, filter: NO_FILTER, now: NOW, act });
  const text = textOf(v);
  assert.match(text, /Machines \(3\)/);
  assert.match(text, /Next task:\s+beta has the most room: load \d+(\.\d)? for 16 cores, \d+ GB of RAM available\./);
  assert.match(text, /alpha.*here.*busy.*\d+ %.*load \d+\.\d \/ 12.*2 at work, 1 stuck/s);
  assert.match(text, /beta.*ok.*1 at work, 1 stuck/s);
  assert.match(text, /laptop.*unreachable.*not known/s);
  const rows = findAll(v, (n) => n.tag === 'tr' && n.props.class?.startsWith('mrow'));
  assert.deepEqual(rows.map((c) => c.props.class), ['mrow busy', 'mrow ok', 'mrow unreachable']);
  assert.match(findAll(rows[2], (n) => n.tag === 'button')[0].props['aria-label'], /^laptop, unreachable since \d\d:\d\d:\d\d/);
  buttons(v, 'beta')[0].props.onclick({});
  assert.deepEqual(calls.pop().slice(0, 2), ['openMachine', 'beta']);
  const only = machineList({ machines, filter: { ...NO_FILTER, machine: 'beta' }, now: NOW, act });
  assert.equal(findAll(only, (n) => n.tag === 'tr' && n.props.class?.startsWith('mrow'))[1].props.class, 'mrow ok only');
});

test('one machine alone: a row, no chips, no choice of machine; no machine read: no list', () => {
  const alone = { ...state, machines: state.machines.filter((m) => m.local) };
  const one = machinesOf(alone, boardOf(alone).bars);
  const v = machineList({ machines: one, filter: NO_FILTER, now: NOW, act });
  assert.match(textOf(v), /This machine/);
  assert.doesNotMatch(textOf(v), /Next task/);
  assert.equal(machineChip('alpha', one.many), null);
  assert.equal(machineList({ machines: { list: [], many: false, next: null }, filter: NO_FILTER, now: NOW, act }), null);
  assert.equal(findAll(liveList({ live: board.live, now: NOW, status: 'live', act, machines: one.list }), (n) => n.props['aria-pressed'] && /^alpha/.test(textOf(n))).length, 0);
});

test('chips: rows at work, stopped rows, needs and lanes say their machine when there are several', () => {
  const live = liveList({ live: board.live, now: NOW, status: 'live', act, many: true });
  assert.deepEqual(new Set(chips(live)), new Set(['alpha', 'beta']));
  assert.deepEqual(chips(liveList({ live: board.live, now: NOW, status: 'live', act })), []);
  assert.ok(chips(stoppedList({ stopped: board.stopped, now: NOW, expanded: new Set(), act, many: true })).every((c) => c === 'alpha'));
  assert.deepEqual(new Set(chips(needsList({ needs: board.needs, now: NOW, act, many: true, machineOf: machineOfSource(state) }))), new Set(['alpha']));
  const win = windowOf({ span: null, end: null }, { now: NOW, first: NOW - 4 * 3_600_000 });
  const lanes = board.lanes.map((lane) => ({ ...lane, ...place(lane.bars, win, 1000, (t) => t.length * 6) }));
  const drawn = timeline({ state, board, lanes, hiddenLanes: 0, win, width: 1000, ticks: [], marks: [], now: NOW, view: { span: null, end: null }, filter: { ...NO_FILTER, machine: 'beta' }, selected: null, pick: null, pending: [], act, many: true });
  assert.ok(chips(drawn).includes('beta'));
  assert.match(textOf(drawn), /Only on beta ×/);
  // Agents of two machines never share a lane.
  assert.ok(board.lanes.every((l) => new Set(l.bars.map((b) => b.machine)).size === 1));
});

test('the filter by machine, and the search by its name', () => {
  const beta = filterBars(board.bars, { ...NO_FILTER, machine: 'beta' });
  assert.deepEqual(beta.map((b) => b.label).sort(), ['curve fit', 'e2e suite', 'load test']);
  assert.equal(filterBars(board.bars, { ...NO_FILTER, text: 'beta' }).length, 3);
  assert.equal(filterBars(boardOf(aloneState()).bars, { ...NO_FILTER, text: 'alpha' }).length, 0); // one machine: its name finds nothing
});
function aloneState() {
  return { ...state, machines: state.machines.filter((m) => m.local), sources: state.sources.filter((s) => s.machine === 'alpha') };
}

test('a machine in the drawer: its load with history, disk, processes, its agents and sources', () => {
  const beta = byName('beta');
  const v = machineView({ machine: beta, notes: [{ id: 'beta--demo-agents', label: 'Agents', tone: 'ok', text: 'read' }], now: NOW, act, filter: NO_FILTER });
  const text = textOf(v);
  assert.match(text, /^ok\s+Below every limit\./);
  assert.match(text, /Read over ssh as demo@beta/);
  assert.match(text, /beta, Linux 6\.8\.0/);
  assert.match(text, /CPU\s+\d+ %.*RAM used\s+\d+ GB of 64 GB, pressure normal.*Load by core\s+ [\d.]+ \/ [\d.]+ \/ [\d.]+ over 1, 5, 15 min, 16 cores/s);
  assert.match(text, /Swap 1\.2 GB of 4 GB.*Disk 1\.2 TB used of 2 TB, 760 GB free.*Processes 3 Claude Code, 6 of tests/s);
  assert.match(text, /At work \(1\).*e2e suite\s+Checkout CI, at work.*Quiet \(1\).*load test.*Ended or stopped \(1\).*curve fit/s);
  assert.match(text, /Sources\s+Agents\s+read$/s);
  buttons(v, 'e2e suite')[0].props.onclick({});
  assert.equal(calls.pop()[0], 'select');
  buttons(v, 'Show only its agents')[0].props.onclick();
  assert.deepEqual(calls.pop(), ['filter', { machine: 'beta' }]);
});

test('an unreachable machine in the drawer: since when, why, the next try', () => {
  const text = textOf(machineView({ machine: byName('laptop'), notes: [], now: NOW, act, filter: NO_FILTER }));
  assert.match(text, /^unreachable\s+since \d\d:\d\d:\d\d\.\s/);
  assert.match(text, /ssh failed: connect to host laptop port 22: Operation timed out/);
  assert.match(text, /Tries 1 failed, next at/);
  assert.match(text, /It never answered/);
  assert.match(text, /No agent of this folder was seen on it/);
});

test('the key m goes through the machines, then back to all', () => {
  const store = createStore({ filter: NO_FILTER, view: { span: null, end: null }, agent: null, plan: null, marks: null, machine: null, detail: null, folds: new Set(), agentsShow: 'all' }, () => {});
  const model = () => ({ board, machines, clock: { now: NOW, first: NOW }, view: store.get().view, win: windowOf(store.get().view, { now: NOW, first: NOW - 3_600_000 }), width: 1000, lanes: [] });
  const dom = new Proxy({}, { get: () => () => {} });
  const actions = createActions({ store, detail: { open: async () => {}, close: () => {} }, model, dom });
  let handler;
  attachKeys({ addEventListener: (_, fn) => { handler = fn; } }, actions);
  const press = (key) => handler({ key, target: { closest: () => null }, preventDefault() {} });
  const seen = [];
  for (let i = 0; i < 4; i += 1) {
    press('m');
    seen.push(store.get().filter.machine);
  }
  assert.deepEqual(seen, ['alpha', 'beta', 'laptop', null]);
  actions.openMachine('beta', {});
  assert.equal(store.get().machine, 'beta');
  assert.equal(actions.close(), true);
  assert.equal(store.get().machine, null);
});

test('the demo without machines has neither strip nor chips', async () => {
  const plain = await demoState(NOW);
  const m = machinesOf(plain, boardOf(plain).bars);
  assert.deepEqual(m, { list: [], many: false, next: null });
  assert.equal(new Set(boardOf(plain).bars.map((b) => b.machine)).has(null), true);
  assert.deepEqual([size(1.5e9), size(64e9), size(2e12), size(NaN)], ['1.5 GB', '64 GB', '2 TB', '–']);
});
