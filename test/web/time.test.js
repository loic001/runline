import test from 'node:test';
import assert from 'node:assert/strict';
import { clock, span, ticks, when } from '../../src/web/model/time.js';

const at = (...parts) => new Date(...parts).getTime();

test('durations are short and never round up to a wrong unit', () => {
  const s = 1000, m = 60 * s, h = 60 * m, d = 24 * h;
  for (const [ms, text] of [[0, '0 s'], [-5, '0 s'], [4 * s, '4 s'], [59.9 * s, '59 s'], [m, '1 min'], [26 * m + 50 * s, '26 min'], [h, '1 h'], [2 * h + 8 * m, '2 h 8 min'], [d, '1 d'], [3 * d + 4 * h, '3 d 4 h']])
    assert.equal(span(ms), text);
});

test('a time of another day carries its date', () => {
  const now = at(2026, 11, 1, 19, 15, 29);
  assert.equal(clock(now), '19:15');
  assert.equal(clock(now, true), '19:15:29');
  assert.equal(when(at(2026, 11, 1, 8, 5, 9), now), '08:05:09');
  assert.match(when(at(2026, 10, 30, 8, 5, 9), now), /30.*08:05:09|08:05:09.*30/);
  assert.equal(when(null, now), 'time unknown');
});

test('ticks fall on round local times, with room for their text', () => {
  const list = ticks(at(2026, 11, 1, 16, 4), at(2026, 11, 1, 19, 20), 1180);
  assert.deepEqual(list.slice(0, 2).map((t) => t.label), ['16:30', '17:00']);
  for (const width of [200, 360, 1180]) {
    for (const hours of [0.02, 0.5, 2, 9, 50, 400]) {
      const from = at(2026, 11, 1, 16, 4), to = from + hours * 3_600_000;
      const found = ticks(from, to, width);
      assert.ok(found.length <= width / 60 + 1, `${width} ${hours}`);
      assert.ok(found.length >= 1 || width === 200, `${width} ${hours}`);
      for (const t of found) assert.ok(t.at >= from && t.at <= to);
    }
  }
});

test('when ticks are days, their label is the day', () => {
  const found = ticks(at(2026, 10, 20), at(2026, 11, 1), 1000);
  assert.ok(found.every((t) => new Date(t.at).getHours() === 0 && !t.label.includes(':')));
});

test('a nonsense window gives no tick', () => assert.deepEqual(ticks(5, 5, 100), []));
