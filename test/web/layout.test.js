import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultView, cluster, pan, place, presetOf, windowOf, zoom, zoomTo } from '../../src/web/model/layout.js';

const MIN = 60_000, H = 60 * MIN, NOW = 1_800_000_000_000;
const measure = (text) => text.length * 6;
const clock = { now: NOW, first: NOW - 4 * H };

test('a window follows now, with a little room after it', () => {
  const w = windowOf({ span: 2 * H, end: null }, clock);
  assert.equal(w.from, NOW - 2 * H);
  assert.ok(w.to > NOW && w.to < NOW + 10 * MIN);
  assert.equal(w.follows, true);
});

test('all begins a little before the first start; without any, one hour', () => {
  const w = windowOf({ span: null, end: null }, clock);
  assert.ok(w.from < clock.first && w.from > clock.first - H);
  assert.equal(windowOf({ span: null, end: null }, { now: NOW, first: null }).from, NOW - H);
});

test('a window in the past stays where it is', () => {
  assert.deepEqual(windowOf({ span: H, end: NOW - H }, clock), { from: NOW - 2 * H, to: NOW - H, follows: false });
});

test('zoom keeps the moment under the pointer', () => {
  const view = { span: H, end: NOW - H };
  const at = NOW - 1.25 * H;
  const w0 = windowOf(view, clock), w1 = windowOf(zoom(view, 0.5, at, clock), clock);
  const ratio = (w) => (at - w.from) / (w.to - w.from);
  assert.ok(Math.abs(ratio(w0) - ratio(w1)) < 1e-9);
  assert.equal(w1.to - w1.from, H / 2);
});

test('zoom while following keeps following, and stays within its limits', () => {
  assert.equal(zoom({ span: 2 * H, end: null }, 0.5, NOW, clock).end, null);
  let view = { span: H, end: NOW - H };
  for (let i = 0; i < 60; i++) view = zoom(view, 0.5, NOW - 1.5 * H, clock);
  assert.ok(windowOf(view, clock).to - windowOf(view, clock).from >= MIN);
  for (let i = 0; i < 99; i++) view = zoom(view, 2, NOW - 1.5 * H, clock);
  const w = windowOf(view, clock);
  assert.ok(w.to - w.from <= 40 * 24 * H);
});

test('pan leaves now, and comes back to following when it reaches it', () => {
  const left = pan({ span: H, end: null }, -20 * MIN, clock);
  assert.equal(windowOf(left, clock).follows, false);
  assert.equal(windowOf(pan(left, 10 * H, clock), clock).follows, true);
  assert.equal(windowOf(pan(left, 10 * H, clock), clock).from, NOW - H);
});

test('a period drawn with the pointer becomes the window', () => {
  assert.deepEqual(windowOf(zoomTo(NOW - H, NOW - 2 * H, clock), clock), { from: NOW - 2 * H, to: NOW - H, follows: false });
  assert.equal(windowOf(zoomTo(NOW - H, NOW + MIN, clock), clock).follows, true);
});

test('the preset in use', () => {
  assert.equal(presetOf({ span: 30 * MIN, end: null }), '30m');
  assert.equal(presetOf({ span: 2 * H, end: null }), '2h');
  assert.equal(presetOf({ span: null, end: null }), 'all');
  assert.equal(presetOf({ span: 2 * H, end: 5 }), null);
});

test('first look: all when it is short or old, else the last two hours', () => {
  const look = (first, last) => presetOf(defaultView({ now: NOW, first, last }));
  assert.equal(look(NOW - 4 * H, NOW), 'all');
  assert.equal(look(NOW - 9 * H, NOW), '2h');
  assert.equal(look(NOW - 9 * H, NOW - 5 * H), 'all');
  assert.equal(look(null, null), 'all');
});

const bar = (id, from, to, label = 'x', note = '') => ({ id, from, to, tail: null, label, note, look: 'done' });
const win = { from: 0, to: 1000 };

test('bars and their words never overlap on a row', () => {
  const bars = Array.from({ length: 40 }, (_, i) => bar(`b${i}`, i * 25, i * 25 + (i % 4) * 30 + 5, 'name'.repeat(i % 3 + 1)));
  const { placed, rows } = place(bars, win, 800, measure);
  assert.equal(placed.length, 40);
  for (let r = 0; r < rows; r++) {
    const row = placed.filter((p) => p.row === r).sort((a, b) => a.left - b.left);
    for (let i = 1; i < row.length; i++) assert.ok(row[i].left >= row[i - 1].right, `${row[i].id}`);
  }
});

test('a label goes inside when it fits, else after, and before at the right edge', () => {
  const { placed: [a, b, c] } = place([bar('a', 0, 500, 'short'), bar('b', 500, 510, 'a long label'), bar('c', 990, 1000, 'at the edge')], win, 800, measure);
  assert.deepEqual([a.side, b.side, c.side], ['in', 'after', 'before']);
});

test('on a small screen no words begin before the edge; the note goes first, then the end of the name', () => {
  for (const width of [320, 360]) {
    for (let from = 0; from < 1000; from += 7) {
      for (const size of [1, 60, 400]) {
        for (const note of ['', '4 findings, 1 to fix']) {
          const [p] = place([bar('a', from, Math.min(1000, from + size), 'review correctness 2 of the lamps', note)], win, width, measure).placed;
          assert.ok(p.side !== 'before' || (p.left >= 0 && p.x - p.most >= 0), `${width} ${from} ${size}`);
          assert.ok(p.text.startsWith('review correctness 2'));
        }
      }
    }
  }
  const at = (from, label) => place([bar('a', from, from + 10, label, 'a long note of words')], win, 360, measure).placed[0];
  assert.deepEqual([at(500, 'short name').text, at(500, 'short name').side], ['short name', 'before']);
  assert.deepEqual([at(100, 'short name').text, at(100, 'short name').side], ['short name, a long note of words', 'after']);
  const long = at(600, 'a name that is far too long for the room there');
  assert.deepEqual([long.side, Math.round(long.most)], ['before', 216]);
});

test('words are never written on the hatching of a cut', () => {
  assert.equal(place([{ ...bar('a', 0, 500, 'short'), look: 'cut' }], win, 800, measure).placed[0].side, 'after');
});

test('a window moved in time keeps every bar on its row', () => {
  const bars = Array.from({ length: 20 }, (_, i) => bar(`b${i}`, i * 40, i * 40 + 90));
  const rowsOf = (w) => place(bars, w, 800, measure).rowOf;
  assert.deepEqual([...rowsOf({ from: 100, to: 1100 })], [...rowsOf({ from: 137, to: 1137 })]);
});

test('only bars in the window are placed; one that began before it starts at its edge', () => {
  const { placed } = place([bar('old', -500, -100), bar('over', -500, 300), bar('next', 2000, 2100)], win, 800, measure);
  assert.deepEqual(placed.map((p) => p.id), ['over']);
  assert.equal(placed[0].x, 0);
  assert.equal(placed[0].w, 240);
});

test('a very short bar can still be seen', () => assert.ok(place([bar('a', 10, 10)], win, 800, measure).placed[0].w >= 3));

test('marks of one kind that would touch become one; those outside are left out', () => {
  const marks = [1, 2, 3, 400].map((at, i) => ({ id: `m${i}`, kind: 'commit', at }));
  const groups = cluster([...marks, { id: 'z', kind: 'cut', at: 2 }, { id: 'far', kind: 'commit', at: 5000 }], win, 800);
  assert.deepEqual(groups.map((g) => [g.kind, g.marks.length]), [['commit', 3], ['cut', 1], ['commit', 1]]);
});

test('a bar outside the window leaves no words at its edge', () => {
  assert.deepEqual(place([bar('old', -100, -5, 'a very long label here')], win, 800, measure).placed, []);
  assert.deepEqual(place([bar('next', 1001, 1100, 'a very long label here')], win, 800, measure).placed, []);
});

test('a row with nothing to see in the window takes no place', () => {
  const { placed, rows } = place([bar('a', -900, 5), bar('b', -900, -100), bar('c', -900, 300)], win, 800, measure);
  assert.deepEqual([placed.map((p) => p.row), rows], [[0, 1], 2]);
});
