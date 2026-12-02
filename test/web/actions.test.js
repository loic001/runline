import test from 'node:test';
import assert from 'node:assert/strict';
import { demoState } from '../../src/demo/index.js';
import { createActions } from '../../src/web/actions.js';
import { createStore } from '../../src/web/lib/store.js';
import { boardOf } from '../../src/web/model/board.js';
import { NO_FILTER, firstStart, filterBars, barsIn } from '../../src/web/model/lanes.js';
import { windowOf } from '../../src/web/model/layout.js';

const MIN = 60_000, NOW = 1_800_000_000_000;
const state = await demoState(NOW);
function setup(view = { span: 30 * MIN, end: null }, { narrow = false } = {}) {
  const store = createStore({ filter: NO_FILTER, view, agent: null, plan: null, marks: null, detail: null, folds: new Set(), agentsShow: 'all' }, () => {});
  const done = [];
  const model = () => {
    const board = boardOf(state, { filter: store.get().filter });
    const clock = { now: NOW, first: firstStart(board.bars) };
    return { board, clock, view: store.get().view, win: windowOf(store.get().view, clock), width: 1000, lanes: [], narrow };
  };
  const dom = new Proxy({}, { get: (_, name) => (...args) => { done.push([name, ...args]); } });
  const detail = { open: async (agentId, attemptId) => store.set({ detail: { agentId, attemptId } }), close: () => store.set({ detail: null }) };
  const act = createActions({ store, detail, model, dom });
  const visible = () => barsIn(filterBars(model().board.bars, store.get().filter), model().win);
  return { act, store, done, visible };
}

test('a filter whose matches are all outside of the period shows them', () => {
  const { act, visible, store } = setup();
  act.filter({ looks: ['cut'] });
  assert.equal(visible().length, 5);
  assert.notEqual(store.get().view.end, null);
  const search = setup();
  search.act.filter({ text: 'ferry' });
  assert.equal(search.visible().length, 4);
});

test('a filter with a match in the period, or none at all, moves nothing', () => {
  for (const more of [{ looks: ['running'] }, { text: 'nothing like it' }, { text: '' }]) {
    const { act, store } = setup();
    const before = store.get().view;
    act.filter(more);
    assert.equal(store.get().view, before);
  }
});

test('from a list the page does not move; from the timeline the bar is shown; closing brings the page back', async () => {
  const { act, done } = setup();
  const names = () => done.splice(0).map(([name]) => name);
  act.select('demo-agents:contract', 'demo-agents:contract.1', {});
  await null;
  assert.deepEqual(names(), ['remember']);
  act.close();
  assert.ok(names().includes('restore'));
  act.select('demo-agents:contract', 'demo-agents:contract.1', {}, { show: true });
  await null;
  await null;
  assert.deepEqual(names(), ['remember', 'showBar']);
});

test('what is open can be shown in the timeline', async () => {
  const { act, store, done, visible } = setup();
  await act.select('demo-agents:contract', 'demo-agents:contract.1', {});
  assert.equal(store.get().folds.has('timeline'), false);
  act.showInTimeline();
  assert.ok(visible().some((b) => b.id === 'demo-agents:contract.1'));
  assert.equal(done.at(-1)[0], 'showBar');
  assert.ok(store.get().detail);
  assert.equal(store.get().folds.has('timeline'), true, 'the timeline opens');
});

test('folds open and close; the search, a period and the keys of time open the timeline', () => {
  const { act, store, done } = setup();
  act.fold('stopped');
  assert.deepEqual([...store.get().folds], ['stopped']);
  act.fold('stopped');
  assert.deepEqual([...store.get().folds], []);
  act.search();
  assert.deepEqual([[...store.get().folds], store.get().focusNext], [['timeline'], { search: true }]);
  act.search();
  assert.equal(done.at(-1)[0], 'search', 'once open, the field takes the focus at once');
  act.fold('timeline');
  act.preset(30 * MIN);
  assert.deepEqual([...store.get().folds], ['timeline']);
  act.showAgents('stuck');
  assert.deepEqual([store.get().agentsShow, done.at(-1)], ['stuck', ['jump', 'agents']]);
  act.showAgents('all');
  assert.equal(store.get().agentsShow, 'all');
});

test('on a small screen, showing in the timeline closes the drawer and stays there', async () => {
  const { act, store, done, visible } = setup(undefined, { narrow: true });
  await act.select('demo-agents:contract', 'demo-agents:contract.1', {});
  act.showInTimeline();
  assert.deepEqual([store.get().agent, store.get().detail, store.get().focusNext], [null, null, { bar: 'demo-agents:contract.1' }]);
  assert.ok(visible().some((b) => b.id === 'demo-agents:contract.1'));
  const names = done.map(([name]) => name);
  assert.ok(names.includes('forget') && names.includes('showBar') && !names.includes('restore'));
});

test('what a filter hides can be shown in the timeline', async () => {
  const { act, visible } = setup();
  act.filter({ text: 'ferry' });
  await act.select('demo-agents:contract', 'demo-agents:contract.1', {});
  act.showInTimeline();
  assert.ok(visible().some((b) => b.id === 'demo-agents:contract.1'));
});

test('on a small screen the focus goes into the drawer however it is opened', () => {
  for (const [narrow, focus] of [[true, { drawer: true }], [false, null]]) {
    const { act, store } = setup(undefined, { narrow });
    act.select('demo-agents:contract', null, { detail: 1 });
    assert.deepEqual(store.get().focusNext, focus);
    act.selectPlan('x', { detail: 1 });
    assert.deepEqual(store.get().focusNext, focus);
  }
});
