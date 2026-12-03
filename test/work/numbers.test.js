// Numbered resources (task 2.5): the next number above the branch and above what is reserved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { highestPresent, reserve, numberedName } from '../../src/work/core/numbers.js';

const PATTERN = 'NNNN_*.sql';
const held = (number, item, state = 'held') => ({ project: 'atlas', resource: 'migrations', number, item, state, at: 1 });
const go = (over) => reserve({ project: 'atlas', resource: 'migrations', present: 14, items: [], reservations: [], now: 1000, ...over });

test('highestPresent reads the number of each file that fits the pattern, 0 when none', () => {
  assert.equal(highestPresent(['0001_a.sql', '0014_b.sql', '0009_c.sql'], PATTERN), 14);
  assert.equal(highestPresent([], PATTERN), 0);
  assert.equal(highestPresent(['README.md', 'seed.sql', '014_short.sql', '00015_long.sql', '0003_a.txt'], PATTERN), 0, 'only names that fit count');
  assert.equal(highestPresent(['packages/db/migrations/0007_x.sql', '0002_y.sql'], PATTERN), 7, 'a path counts by its file name');
  assert.equal(highestPresent(['ADR-0004-use-x.md', 'ADR-0012-use-y.md'], 'ADR-NNNN-*.md'), 12);
  assert.equal(highestPresent(['0005_a.b.sql'], 'NNNN_*.sql'), 5, '* stands for any text');
});

test('numberedName puts the number, padded, where the Ns are', () => {
  assert.equal(numberedName(PATTERN, 15), '0015_*.sql');
  assert.equal(numberedName('ADR-NNN-*.md', 7), 'ADR-007-*.md');
  assert.equal(numberedName('NN_*.sql', 123), '123_*.sql', 'a number wider than the pattern is written whole');
});

test('two items get 0015 and 0016 over a branch that holds 0014', () => {
  const added = go({ items: ['atlas/billing/2.1', 'atlas/search/1.1'] });
  assert.deepEqual(added, [{ ...held(15, 'atlas/billing/2.1'), at: 1000 }, { ...held(16, 'atlas/search/1.1'), at: 1000 }]);
});

test('run twice it adds nothing: an item that holds a number keeps it, a merged one is not given another', () => {
  const items = ['atlas/billing/2.1', 'atlas/search/1.1'];
  const first = go({ items });
  assert.deepEqual(go({ items, reservations: first }), []);
  assert.deepEqual(go({ items: ['atlas/billing/2.1'], reservations: [held(15, 'atlas/billing/2.1', 'merged')], present: 14 }), []);
});

test('a number above the branch that is held or merged is counted; the branch catching up changes nothing', () => {
  const reservations = [held(15, 'atlas/billing/2.1'), held(16, 'atlas/search/1.1', 'merged')];
  assert.deepEqual(go({ items: ['atlas/x/1.1'], reservations }).map((r) => r.number), [17]);
  assert.deepEqual(go({ items: ['atlas/x/1.1'], reservations, present: 20 }).map((r) => r.number), [21]);
});

test('a released 0015 is not given again while 0016 is reserved, and is when nothing higher is held', () => {
  const reservations = [held(15, 'atlas/billing/2.1', 'released'), held(16, 'atlas/search/1.1')];
  assert.deepEqual(go({ items: ['atlas/x/1.1'], reservations }).map((r) => r.number), [17]);
  assert.deepEqual(go({ items: ['atlas/x/1.1'], reservations: [held(15, 'atlas/billing/2.1', 'released')] }).map((r) => r.number), [15]);
  assert.deepEqual(go({ items: ['atlas/x/1.1'], reservations: [held(16, 'atlas/search/1.1', 'released'), held(15, 'atlas/billing/2.1', 'released')] }).map((r) => r.number), [15]);
});

test('another project or resource does not count, and an item listed twice gets one number', () => {
  const others = [{ ...held(30, 'atlas/a/1.1'), resource: 'docs' }, { ...held(40, 'harbour/a/1.1'), project: 'harbour' }];
  assert.deepEqual(go({ items: ['atlas/x/1.1', 'atlas/x/1.1'], reservations: others }).map((r) => [r.number, r.item]), [[15, 'atlas/x/1.1']]);
});

test('the input is not changed and the same input gives the same answer', () => {
  const input = { project: 'atlas', resource: 'migrations', present: 14, items: ['atlas/a/1.1'], reservations: Object.freeze([Object.freeze(held(15, 'atlas/b/1.1'))]), now: 5 };
  Object.freeze(input.items);
  assert.deepEqual(reserve(input), reserve(input));
});
