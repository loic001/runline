// The board as it reads at a glance: summary, plans, what waits, machines, agents, folds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { forecast } from '../../src/core/eta.js';
import { demoMachinesState } from '../../src/demo/index.js';
import { readAddress, writeAddress } from '../../src/web/model/address.js';
import { boardOf } from '../../src/web/model/board.js';
import { NO_FILTER } from '../../src/web/model/lanes.js';
import { machinesOf } from '../../src/web/model/machines.js';
import { planRows, summaryOf } from '../../src/web/model/overview.js';
import { fold } from '../../src/web/views/fold.js';
import { liveList } from '../../src/web/views/live.js';
import { machineList } from '../../src/web/views/machines.js';
import { needsList } from '../../src/web/views/needs.js';
import { planTable } from '../../src/web/views/plans.js';
import { summaryStrip } from '../../src/web/views/summary.js';
import { findAll, textOf } from './fake-dom.js';

const NOW = 1_800_000_000_000;
const state = await demoMachinesState(NOW);
const board = boardOf(state);
const machines = machinesOf(state, board.bars);
const estimates = forecast(state, { now: NOW });
const calls = [];
const act = new Proxy({}, { get: (_, name) => (...args) => calls.push([name, ...args]) });
const buttons = (v, text) => findAll(v, (n) => n.tag === 'button' && textOf(n).includes(text));
const clock = (t) => new Date(t).toTimeString().slice(0, 5);

test('the summary: tasks done with a bar, the finish and its P90, at work, stuck, what waits', () => {
  const sum = summaryOf({ est: estimates.all, board });
  assert.deepEqual([sum.done, sum.total, sum.working, sum.stuck, sum.waits], [6, 12, 3, 2, 2]);
  const v = summaryStrip({ summary: sum, now: NOW, act });
  const text = textOf(v);
  const p50 = clock(estimates.all.eta.p50At);
  assert.match(text, /6\s*\/\s*12.*tasks done/s);
  assert.match(text, new RegExp(`~${p50}.*P90 \\d\\d:\\d\\d`, 's'));
  assert.match(text, /At work\s+3\s+agents.*Stuck\s+2\s+no sign for 5 min.*Waits for you\s+2\s+questions, answer below/s);
  assert.equal(findAll(v, (n) => n.props.class === 'track').length, 1);
  assert.equal(findAll(v, (n) => n.props.role === 'progressbar' && n.props['aria-valuenow'] === '6' && n.props['aria-valuemax'] === '12').length, 1);
  findAll(v, (n) => n.tag === 'button' && /wait for you/.test(n.props['aria-label'] ?? ''))[0].props.onclick({ preventDefault() {} });
  assert.deepEqual(calls.pop().slice(0, 2), ['jump', 'needs']);
  findAll(v, (n) => n.tag === 'button' && /stuck/.test(n.props['aria-label'] ?? ''))[0].props.onclick({ preventDefault() {} });
  assert.deepEqual(calls.pop(), ['showAgents', 'stuck']);
  // No estimate: said, never a time.
  const none = summaryStrip({ summary: summaryOf({ est: { ...estimates.all, eta: null, says: 'not enough finished tasks yet' }, board }), now: NOW, act });
  const [finish] = findAll(none, (n) => n.props.class === 'figure finish');
  assert.match(textOf(finish), /not known.*not enough finished tasks yet/s);
  assert.doesNotMatch(textOf(finish), /P90|~/);
});

test('plans: one row each, the stuck first, then the latest finish; a row opens its plan', () => {
  const rows = planRows({ plans: state.plans, estimates: estimates.plans, state, board });
  assert.deepEqual(rows.map((r) => [r.plan.title, r.stuck, r.working]), [['Harbour map', 1, 1], ['Tide tables', 1, 1], ['Ferry times', 0, 0]]);
  const v = planTable({ rows, now: NOW, act, all: true });
  assert.deepEqual(findAll(v, (n) => n.tag === 'th' && n.props.scope === 'col').map(textOf), ['Plan', 'Done', 'At work', 'Stuck', 'Finishes']);
  const text = textOf(v);
  assert.match(text, /Harbour map\s+0\/4.*Tide tables.*1 waits for a person\s+3\/5.*Ferry times\s+3\/3.*all done/s);
  assert.match(text, new RegExp(`~${clock(estimates.plans.get('demo-plans:tide-tables').eta.p50At)} \\(P90 \\d\\d:\\d\\d\\)`));
  buttons(v, 'Tide tables')[0].props.onclick({});
  assert.deepEqual(calls.pop().slice(0, 2), ['selectPlan', 'demo-plans:tide-tables']);
  // Folded: the open plans only, the rest one click away.
  const folded = planTable({ rows, now: NOW, act, all: false });
  assert.doesNotMatch(textOf(folded), /Ferry times/);
  buttons(folded, 'Show all 3 plans')[0].props.onclick();
  assert.deepEqual(calls.pop(), ['fold', 'plans']);
});

test('machines: one row each, its state in words, full in place of saturated, the next task', () => {
  const full = { ...machines, list: machines.list.map((m) => (m.name === 'alpha' ? { ...m, look: 'saturated' } : m)) };
  const v = machineList({ machines: full, filter: NO_FILTER, now: NOW, act });
  const text = textOf(v);
  assert.match(text, /Machines \(3\)/);
  assert.match(text, /Next task:\s+beta has the most room/);
  assert.match(text, /alpha.*full.*\d+ %.*load \d+\.\d \/ 12.*2 at work, 1 stuck/s);
  assert.match(text, /beta.*ok.*1 at work, 1 stuck/s);
  assert.match(text, /laptop.*unreachable.*not known/s);
  assert.doesNotMatch(text, /saturated/);
  const rows = findAll(v, (n) => n.tag === 'tr' && n.props.class?.startsWith('mrow'));
  assert.deepEqual(rows.map((r) => r.props.class), ['mrow saturated', 'mrow ok', 'mrow unreachable']);
  const open = findAll(rows[1], (n) => n.tag === 'button')[0];
  assert.match(open.props['aria-label'], /^beta, ok/);
  open.props.onclick({});
  assert.deepEqual(calls.pop().slice(0, 2), ['openMachine', 'beta']);
});

test('agents: one line each, what it does cut to its first line; all, stuck or one machine', () => {
  const live = board.live.map((b) => (b.label === 'tide chart' ? { ...b, attempt: { ...b.attempt, doing: 'Run the chart tests\nthen more\nand more' } } : b));
  const view = (more = {}) => liveList({ live, crew: board.crew, now: NOW, status: 'live', act, many: true, machines: machines.list, filter: NO_FILTER, show: 'all', ...more });
  const text = textOf(view());
  assert.match(text, /Agents at work \(5\)/);
  assert.match(text, /Run the chart tests/);
  assert.doesNotMatch(text, /then more/);
  assert.match(text, /map search.*stuck, no sign for/s);
  const filters = findAll(view(), (n) => n.tag === 'button' && n.props['aria-pressed']);
  assert.deepEqual(filters.map((b) => [textOf(b), b.props['aria-pressed']]), [['All 5', 'true'], ['Stuck 2', 'false'], ['alpha 3', 'false'], ['beta 2', 'false']]);
  filters[1].props.onclick();
  assert.deepEqual(calls.pop(), ['showAgents', 'stuck']);
  filters[3].props.onclick();
  assert.deepEqual(calls.pop(), ['filter', { machine: 'beta' }]);
  const rows = (v) => findAll(v, (n) => n.tag === 'button' && n.props.class === 'row').map((b) => textOf(b));
  assert.equal(rows(view({ show: 'stuck' })).length, 2);
  assert.ok(rows(view({ show: 'stuck' })).every((r) => /stuck/.test(r)));
  assert.deepEqual(rows(view({ filter: { ...NO_FILTER, machine: 'beta' } })).length, 2);
});

test('a fold: closed, a button that says so and nothing else; open, its content', () => {
  const closed = fold({ key: 'timeline', title: 'Timeline', open: false, act, body: () => 'the chart' });
  const [button] = findAll(closed, (n) => n.tag === 'button');
  assert.deepEqual([button.props['aria-expanded'], textOf(closed).includes('the chart')], ['false', false]);
  button.props.onclick();
  assert.deepEqual(calls.pop(), ['fold', 'timeline']);
  const opened = fold({ key: 'timeline', title: 'Timeline', open: true, act, body: () => 'the chart' });
  assert.deepEqual([findAll(opened, (n) => n.tag === 'button')[0].props['aria-expanded'], textOf(opened).includes('the chart')], ['true', true]);
});

test('the address keeps what is open and the agents shown', () => {
  const hash = writeAddress({ looks: [], open: ['timeline', 'stopped'], agents: 'stuck' });
  assert.equal(hash, '#open=stopped%2Ctimeline&agents=stuck');
  assert.deepEqual([readAddress(hash).open, readAddress(hash).agents], [['stopped', 'timeline'], 'stuck']);
  assert.deepEqual([readAddress('#open=evil,plans').open, readAddress('#agents=x').agents], [['plans'], 'all']);
});

test('needs: where it was seen, as chips; the title on one line, two lines of detail, all of it on demand', () => {
  const long = { ...board.needs[0], detail: 'one\ntwo\nthree', seen: ['alpha', 'beta'] };
  const v = needsList({ needs: [long], now: NOW, act, many: true });
  assert.deepEqual(findAll(v, (n) => n.props.class === 'mchip').map(textOf), ['alpha', 'beta']);
  assert.match(textOf(findAll(v, (n) => n.props.class === 'need-seen')[0]), /Seen on\s+alpha\s+beta/);
  const [summary] = findAll(v, (n) => n.tag === 'summary');
  assert.equal(findAll(summary, (n) => n.props.class === 'need-title').length, 1);
  assert.match(textOf(findAll(summary, (n) => n.props.class === 'need-begin')[0]), /^one\ntwo$/);
  assert.match(textOf(findAll(v, (n) => n.props.class === 'long')[0]), /one\ntwo\nthree/);
  // One machine: no chip.
  assert.equal(findAll(needsList({ needs: [{ ...long, seen: ['alpha'] }], now: NOW, act, many: false }), (n) => n.props.class === 'mchip').length, 0);
});
