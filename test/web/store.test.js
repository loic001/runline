import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../../src/web/lib/store.js';

test('several changes in one moment draw once', () => {
  const later = [];
  const store = createStore({ a: 1, b: 1 }, (fn) => later.push(fn));
  let draws = 0;
  store.subscribe(() => { draws += 1; });
  store.set({ a: 2 });
  store.set((s) => ({ b: s.a + 1 }));
  assert.deepEqual([store.get(), later.length, draws], [{ a: 2, b: 3 }, 1, 0]);
  later.shift()();
  store.set({ a: 5 });
  later.shift()();
  assert.equal(draws, 2);
});

test('a change to the same values draws nothing', () => {
  const later = [];
  const store = createStore({ a: 1 }, (fn) => later.push(fn));
  store.set({ a: 1 });
  assert.equal(later.length, 0);
});
