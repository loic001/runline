import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeDocument } from './fake-dom.js';
globalThis.document ??= fakeDocument;
const { h, render } = await import('../../src/web/lib/h.js');

const root = () => document.createElement('main');
const li = (key, ...kids) => h('li', { key }, ...kids);

test('it builds what is described; nothing for null, false and empty lists', () => {
  const r = root();
  render(r, [h('p', { class: 'a', hidden: true, title: null }, 'x ', 3, null, false, [h('b', null, 'y')], [])]);
  const [p] = r.childNodes;
  assert.deepEqual([p.tag, p.attrs, r.text], ['p', { class: 'a', hidden: '' }, 'x 3y']);
});

test('an update changes the words and keeps the nodes', () => {
  const r = root();
  render(r, [h('p', { title: 'a', hidden: true }, 'one')]);
  const p = r.firstChild, text = p.firstChild;
  render(r, [h('p', { title: 'b' }, 'two')]);
  assert.equal(r.firstChild, p);
  assert.equal(p.firstChild, text);
  assert.deepEqual([p.attrs, r.text], [{ title: 'b' }, 'two']);
});

test('keyed nodes follow their key; a new one on top moves no other', () => {
  const r = root();
  render(r, [li('a', 'A'), li('b', 'B')]);
  const [a, b] = r.childNodes;
  render(r, [li('c', 'C'), li('a', 'A2'), li('b', 'B')]);
  assert.deepEqual([r.childNodes[1], r.childNodes[2], r.text], [a, b, 'CA2B']);
  assert.deepEqual([a.moves, b.moves], [1, 1]);
  render(r, [li('b', 'B')]);
  assert.equal(r.firstChild, b);
  assert.deepEqual([r.childNodes.length, b.moves], [1, 1]);
});

test('another tag is another node', () => {
  const r = root();
  render(r, [h('p', null, 'x')]);
  render(r, [h('b', null, 'x')]);
  assert.deepEqual(r.childNodes.map((n) => n.tag), ['b']);
});

test('handlers are the last ones given, and leave', () => {
  const r = root(), calls = [];
  render(r, [h('b', { onclick: () => calls.push(1) })]);
  render(r, [h('b', { onclick: () => calls.push(2) })]);
  r.firstChild.onclick();
  render(r, [h('b', null)]);
  assert.deepEqual([calls, r.firstChild.onclick], [[2], null]);
});

test('style goes through properties, the policy refuses the attribute', () => {
  const r = root();
  render(r, [h('i', { style: { left: '3px', '--k': 'red' } })]);
  render(r, [h('i', { style: { left: '4px' } })]);
  assert.deepEqual([r.firstChild.style.set, r.firstChild.attrs], [{ left: '4px' }, {}]);
});

test('a field is written only when its value differs, so the caret stays', () => {
  const r = root();
  render(r, [h('input', { value: 'a' })]);
  const input = r.firstChild;
  let writes = 0, v = 'ab';
  Object.defineProperty(input, 'value', { get: () => v, set: (x) => { writes += 1; v = x; } });
  render(r, [h('input', { value: 'ab' })]);
  assert.equal(writes, 0);
  render(r, [h('input', { value: '' })]);
  assert.deepEqual([writes, v], [1, '']);
});
