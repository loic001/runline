import test from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../../src/web/connection.js';

function setup(probe) {
  const opened = [], said = [], got = [], later = [];
  class Source {
    constructor(url) { this.url = url; this.on = {}; this.readyState = 1; opened.push(this); }
    addEventListener(name, fn) { this.on[name] = fn; }
    close() { this.readyState = 2; }
  }
  const link = connect({ Source, probe, later: (fn) => later.push(fn), onMessage: (...a) => got.push(a), onStatus: (s) => said.push(s) });
  return { opened, said, got, later, link };
}

test('messages come parsed, with their name', () => {
  const { opened, got } = setup();
  opened[0].on.state({ data: '{"rev":1}' });
  assert.deepEqual([opened[0].url, got], ['../api/stream', [['state', { rev: 1 }]]]);
});

test('a break is said; the browser tries again by itself', () => {
  const { opened, said, later } = setup();
  opened[0].readyState = 0;
  opened[0].onerror();
  assert.deepEqual([said, later.length, opened.length], [['lost'], 0, 1]);
});

test('a refusal says why, and is tried again later', async () => {
  for (const [status, word] of [[401, 'locked'], [503, 'lost'], [0, 'lost']]) {
    const { opened, said, later } = setup(async () => status);
    opened[0].readyState = 2;
    await opened[0].onerror();
    assert.deepEqual([said, later.length], [[word], 1]);
    later[0]();
    assert.equal(opened.length, 2);
  }
});

test('asking for the state again leaves one stream open, and old ones silent', async () => {
  const { opened, said, link, got } = setup();
  link.again();
  assert.deepEqual([opened[0].readyState, opened.length], [2, 2]);
  await opened[0].onerror?.();
  opened[0].on.state({ data: '{"rev":1}' });
  assert.deepEqual([said, got], [[], []]);
});
