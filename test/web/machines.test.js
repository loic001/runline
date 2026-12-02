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
import { machineChip, machineStrip, machineView } from '../../src/web/views/machines.js';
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
  assert.deepEqual(machines.list.map((m) => [m.name, m.look]), [['mac', 'busy'], ['forge', 'ok'], ['vps-1', 'unreachable']]);
  assert.deepEqual(new Set(board.bars.map((b) => b.machine)), new Set(['mac', 'forge']));
  assert.deepEqual(board.bars.filter((b) => b.machine === 'forge').map((b) => b.label).sort(), ['curve fit', 'e2e suite', 'load test']);
  assert.deepEqual([byName('forge').working, byName('forge').quiet, byName('mac').working, byName('mac').quiet], [1, 1, 2, 1]);
  assert.equal(machineOfSource(state)('forge--demo-agents:x'), 'forge');
  assert.equal(machineOfSource({ sources: [], machines: [] })('claude:x'), null);
});

test('the strip: a card per machine with its state, bars, load and agents; where to send the next task', () => {
  const v = machineStrip({ machines, filter: NO_FILTER, now: NOW, act });
  const text = textOf(v);
  assert.match(text, /Machines \(3\)/);
  assert.match(text, /Where to send the next task:\s+forge has the most room: load \d+(\.\d)? for 16 cores, \d+ GB of RAM available\./);
  assert.match(text, /mac.*here.*busy.*CPU.*RAM.*load \d+\.\d \/ 12 cores.*2 at work, 1 quiet/s);
  assert.match(text, /forge.*ok.*1 at work, 1 quiet/s);
  assert.match(text, /vps-1.*unreachable since \d\d:\d\d:\d\d.*what its agents do is not known/s);
  const cards = findAll(v, (n) => n.tag === 'li');
  assert.deepEqual(cards.map((c) => c.props.class), ['card busy', 'card ok', 'card unreachable']);
  assert.equal(findAll(cards[0], (n) => n.props.class === 'spark')[0].kids.length, byName('mac').history.length);
  buttons(v, 'forge')[0].props.onclick({});
  assert.deepEqual(calls.pop().slice(0, 2), ['openMachine', 'forge']);
  buttons(cards[1], 'Only its agents')[0].props.onclick();
  assert.deepEqual(calls.pop(), ['filter', { machine: 'forge' }]);
  const only = machineStrip({ machines, filter: { ...NO_FILTER, machine: 'forge' }, now: NOW, act });
  assert.equal(findAll(only, (n) => n.tag === 'li')[1].props.class, 'card ok only');
  buttons(only, 'Show every machine')[0].props.onclick();
  assert.deepEqual(calls.pop(), ['filter', { machine: null }]);
});

test('one machine alone: a card, no chips, no choice of machine; no machine read: no strip', () => {
  const alone = { ...state, machines: state.machines.filter((m) => m.local) };
  const one = machinesOf(alone, boardOf(alone).bars);
  const v = machineStrip({ machines: one, filter: NO_FILTER, now: NOW, act });
  assert.match(textOf(v), /This machine/);
  assert.doesNotMatch(textOf(v), /Only its agents|Where to send/);
  assert.equal(machineChip('mac', one.many), null);
  assert.equal(machineStrip({ machines: { list: [], many: false, next: null }, filter: NO_FILTER, now: NOW, act }), null);
});

test('chips: rows at work, stopped rows, needs and lanes say their machine when there are several', () => {
  const live = liveList({ live: board.live, crew: board.crew, now: NOW, status: 'live', act, many: true });
  assert.deepEqual(new Set(chips(live)), new Set(['mac', 'forge']));
  assert.deepEqual(chips(liveList({ live: board.live, crew: board.crew, now: NOW, status: 'live', act })), []);
  assert.ok(chips(stoppedList({ stopped: board.stopped, now: NOW, expanded: new Set(), act, many: true })).every((c) => c === 'mac'));
  assert.deepEqual(new Set(chips(needsList({ needs: board.needs, now: NOW, act, many: true, machineOf: machineOfSource(state) }))), new Set(['mac']));
  const win = windowOf({ span: null, end: null }, { now: NOW, first: NOW - 4 * 3_600_000 });
  const lanes = board.lanes.map((lane) => ({ ...lane, ...place(lane.bars, win, 1000, (t) => t.length * 6) }));
  const drawn = timeline({ state, board, lanes, hiddenLanes: 0, win, width: 1000, ticks: [], marks: [], now: NOW, view: { span: null, end: null }, filter: { ...NO_FILTER, machine: 'forge' }, selected: null, pick: null, pending: [], act, many: true });
  assert.ok(chips(drawn).includes('forge'));
  assert.match(textOf(drawn), /Only on forge ×/);
  // Agents of two machines never share a lane.
  assert.ok(board.lanes.every((l) => new Set(l.bars.map((b) => b.machine)).size === 1));
});

test('the filter by machine, and the search by its name', () => {
  const forge = filterBars(board.bars, { ...NO_FILTER, machine: 'forge' });
  assert.deepEqual(forge.map((b) => b.label).sort(), ['curve fit', 'e2e suite', 'load test']);
  assert.equal(filterBars(board.bars, { ...NO_FILTER, text: 'forge' }).length, 3);
  assert.equal(filterBars(boardOf(aloneState()).bars, { ...NO_FILTER, text: 'mac' }).length, 0); // one machine: its name finds nothing
});
function aloneState() {
  return { ...state, machines: state.machines.filter((m) => m.local), sources: state.sources.filter((s) => s.machine === 'mac') };
}

test('a machine in the drawer: its load with history, disk, processes, its agents and sources', () => {
  const forge = byName('forge');
  const v = machineView({ machine: forge, notes: [{ id: 'forge--demo-agents', label: 'Agents', tone: 'ok', text: 'read' }], now: NOW, act, filter: NO_FILTER });
  const text = textOf(v);
  assert.match(text, /^ok\s+Below every limit\./);
  assert.match(text, /Read over ssh as demo@forge/);
  assert.match(text, /forge, Linux 6\.8\.0/);
  assert.match(text, /CPU\s+\d+ %.*RAM used\s+\d+ GB of 64 GB, pressure normal.*Load by core\s+ [\d.]+ \/ [\d.]+ \/ [\d.]+ over 1, 5, 15 min, 16 cores/s);
  assert.match(text, /Swap 1\.2 GB of 4 GB.*Disk 1\.2 TB used of 2 TB, 760 GB free.*Processes 3 Claude Code, 6 of tests/s);
  assert.match(text, /At work \(1\).*e2e suite\s+Checkout CI, at work.*Quiet \(1\).*load test.*Ended or stopped \(1\).*curve fit/s);
  assert.match(text, /Sources\s+Agents\s+read$/s);
  buttons(v, 'e2e suite')[0].props.onclick({});
  assert.equal(calls.pop()[0], 'select');
  buttons(v, 'Show only its agents')[0].props.onclick();
  assert.deepEqual(calls.pop(), ['filter', { machine: 'forge' }]);
});

test('an unreachable machine in the drawer: since when, why, the next try', () => {
  const text = textOf(machineView({ machine: byName('vps-1'), notes: [], now: NOW, act, filter: NO_FILTER }));
  assert.match(text, /^unreachable\s+since \d\d:\d\d:\d\d\.\s/);
  assert.match(text, /ssh failed: connect to host vps-1 port 22: Operation timed out/);
  assert.match(text, /Tries 1 failed, next at/);
  assert.match(text, /It never answered/);
  assert.match(text, /No agent of this folder was seen on it/);
});

test('the key m goes through the machines, then back to all', () => {
  const store = createStore({ filter: NO_FILTER, view: { span: null, end: null }, agent: null, plan: null, marks: null, machine: null, detail: null }, () => {});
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
  assert.deepEqual(seen, ['mac', 'forge', 'vps-1', null]);
  actions.openMachine('forge', {});
  assert.equal(store.get().machine, 'forge');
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
