import test from 'node:test';
import assert from 'node:assert/strict';
import { demoState } from '../../src/demo/index.js';
import { NO_FILTER, barsIn, barsOf, countLooks, filterBars, firstStart, lanesOf, neighbour, marksOf } from '../../src/web/model/lanes.js';

const NOW = new Date(2026, 11, 1, 19, 15).getTime();
const MIN = 60_000;
const demo = await demoState(NOW);
const bars = barsOf(demo);
const bar = (label) => bars.filter((b) => b.label === label);

test('one bar per attempt that has a time', () => {
  assert.equal(bars.length, demo.attempts.length);
  const timeless = { ...demo, attempts: [{ ...demo.attempts[0], startedAt: null, lastSignAt: null }] };
  assert.equal(barsOf(timeless).length, 0);
});

test('work in progress reaches now; silence keeps its last sign and a tail', () => {
  assert.equal(bar('assemble')[0].to, NOW);
  assert.equal(bar('assemble')[0].tail, null);
  const [quiet] = bar('map search');
  assert.deepEqual([quiet.look, quiet.to, quiet.tail], ['quiet', NOW - 12 * MIN, NOW]);
});

test('a result that says nothing ends at its last sign, without tail', () => {
  const [ended] = bar('port names');
  assert.deepEqual([ended.look, ended.to, ended.tail], ['ended', NOW - 51 * MIN, null]);
});

test('the clock of now moves the end of live bars between two messages', () => {
  assert.equal(barsOf({ ...demo, now: NOW + 5000 }).find((b) => b.label === 'assemble').to, NOW + 5000);
});

test('what went wrong is written by the bar, and who waits for a person', () => {
  assert.equal(bar('map layers').at(-1).note, 'partial, waits for you');
  assert.equal(bar('tide alerts')[0].note, 'blocked, waits for you');
  assert.equal(bar('map layers')[0].note, '', 'its hatching says it');
  assert.equal(bar('contract')[0].note, '');
});

test('a cut that was resumed is told from one that was not', () => {
  assert.deepEqual([bar('tide store')[0].resumed, bar('tide store')[1].resumed, bar('offline copy')[0].resumed], [true, false, false]);
});

test('the findings of a review are written by its bar', () => {
  assert.equal(bar('ferry review')[0].note, '3 findings, 1 to fix');
});

test('bars in a period', () => {
  const win = { from: NOW - 60 * MIN, to: NOW };
  const here = barsIn(bars, win);
  assert.ok(here.length && here.length < bars.length);
  assert.ok(here.some((b) => b.look === 'quiet') && !here.some((b) => b.label === 'contract'));
});

test('lanes: by lane name inside a run, the latest run first, agents in order', () => {
  const lanes = lanesOf(demo, bars);
  assert.deepEqual(lanes.map((l) => l.title), ['Contract', 'Tides', 'Map', 'Weather', 'Assembly', 'Timetable', 'Review']);
  assert.equal(lanes[0].run, 'Harbour guide');
  const bare = { ...demo, agents: demo.agents.map((a) => ({ ...a, lane: null })) };
  assert.deepEqual(lanesOf(bare, barsOf(bare)).map((l) => [l.title, l.run]), [['Harbour guide', null], ['Ferry times', null]]);
  const alone = { ...bare, agents: bare.agents.map((a) => ({ ...a, runId: null })) };
  assert.deepEqual(lanesOf(alone, barsOf(alone)).map((l) => l.title), ['Agents']);
});

test('filters: words, looks, run; the counts ignore the looks chosen', () => {
  const only = (more) => filterBars(bars, { ...NO_FILTER, ...more });
  assert.equal(only({}).length, bars.length);
  assert.deepEqual([...new Set(only({ text: ' TIDE chart' }).map((b) => b.label))], ['tide chart']);
  assert.equal(only({ text: 'ferry' }).length, 4);
  assert.equal(only({ text: 'nothing like it' }).length, 0);
  assert.ok(only({ looks: ['cut'] }).every((b) => b.look === 'cut'));
  assert.equal(only({ run: 'demo-agents:ferry' }).length, 4);
  const counts = countLooks(filterBars(bars, { ...NO_FILTER, looks: [] }));
  assert.equal(counts.running, 2);
  assert.equal(Object.values(counts).reduce((a, b) => a + b), bars.length);
});

test('the first start', () => {
  assert.equal(firstStart(bars), NOW - 236 * MIN);
  assert.equal(firstStart([]), null);
});

test('arrows: along a lane, then across lanes to the nearest in time', () => {
  const lanes = lanesOf(demo, bars);
  const tides = lanes.find((l) => l.title === 'Tides');
  const [first, second] = tides.bars;
  assert.equal(neighbour(lanes, first.id, 'right'), second.id);
  assert.equal(neighbour(lanes, second.id, 'left'), first.id);
  assert.equal(neighbour(lanes, first.id, 'left'), first.id);
  const up = neighbour(lanes, first.id, 'up');
  assert.ok(lanes[lanes.indexOf(tides) - 1].bars.some((b) => b.id === up));
  assert.equal(neighbour(lanes, lanes[0].bars[0].id, 'up'), lanes[0].bars[0].id);
  assert.equal(neighbour(lanes, 'gone', 'down'), bar('assemble')[0].id, 'the latest when nothing is chosen');
  assert.equal(neighbour([], 'gone', 'down'), null);
});

test('marks: interruptions with their cause or the words cause unknown; commits', () => {
  const marks = marksOf(demo);
  const known = marks.find((m) => m.kind === 'cut' && m.ids.length === 3);
  assert.match(known.text, /3 agents cut: stopped by a person/);
  assert.match(marks.find((m) => m.kind === 'cut' && m.ids.length === 1).text, /1 agent cut, cause unknown/);
  assert.equal(marks.filter((m) => m.kind === 'commit').length, 3);
});
