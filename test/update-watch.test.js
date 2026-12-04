import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cachePath } from '../src/update/check.js';
import { modeOf, noticeLine, watch } from '../src/update/watch.js';
import { workplace } from './places.js';

test('which commands only read, which refresh, which do nothing', () => {
  const modes = (...lists) => lists.map((a) => modeOf(a));
  assert.deepEqual(modes([], ['--no-open'], ['--port', '0'], ['--read-only']), ['refresh', 'refresh', 'refresh', 'refresh']);
  assert.deepEqual(modes(['work', 'coordinator'], ['work', 'local', '--as', 'maya'], ['work', 'machine']), ['refresh', 'refresh', 'read']);
  assert.deepEqual(modes(['--json'], ['work', 'check'], ['work', 'init'], ['work', 'ctl', 'status'], ['work', 'report'], ['work', 'plan', 'x']), ['read', 'read', 'read', 'read', 'read', 'read']);
  assert.deepEqual(modes(['--json', '--metrics', '--root', '/x'], ['work', 'sync'], ['work'], ['work', '--help'], ['--help'], ['--version'], ['--demo'], ['update'], ['upgrade', '--check'], ['work', 'coordinator', '--help']), Array(10).fill('none'));
});

test('the notice is one line', () => {
  assert.equal(noticeLine({ current: '0.1.0', latest: '0.2.0' }), 'runline 0.2.0 is out (this is 0.1.0). runline update');
});

const cached = (home, latest) => {
  mkdirSync(join(home, '.runline'), { recursive: true });
  writeFileSync(cachePath(home), JSON.stringify({ checkedAt: 1, latest }));
};

test('a one-shot command reads the cache and never runs git', (t) => {
  const { home } = workplace(t);
  cached(home, '0.2.0');
  const w = watch(['--json'], { home, env: {}, current: '0.1.0', git: () => assert.fail('git ran') });
  w.begin();
  assert.deepEqual([w.mode, w.notice()], ['read', { current: '0.1.0', latest: '0.2.0' }]);
});

test('a command that says nothing about versions has no notice, whatever the cache holds', (t) => {
  const { home } = workplace(t);
  cached(home, '0.2.0');
  for (const args of [['--json', '--metrics'], ['--help'], ['work', 'sync']]) assert.equal(watch(args, { home, env: {}, current: '0.1.0' }).notice(), null, args.join(' '));
  assert.equal(watch(['--json'], { home, env: { RUNLINE_UPDATE_CHECK: 'off' }, current: '0.1.0' }).notice(), null);
});

test('a long-running command refreshes in the background and says what it found, once', async (t) => {
  const { home } = workplace(t);
  const said = [];
  const git = async () => ({ code: 0, err: '', out: `${'a'.repeat(40)}\trefs/tags/v0.2.0\n` });
  const w = watch(['work', 'coordinator'], { home, env: {}, now: () => 5, current: '0.1.0', say: (x) => said.push(x), git });
  assert.equal(w.notice(), null);
  w.begin();
  w.begin();
  await w.done();
  assert.deepEqual([w.notice(), said], [{ current: '0.1.0', latest: '0.2.0' }, ['runline 0.2.0 is out (this is 0.1.0). runline update\n']]);
});

test('a notice already given at the start is not said again, and a failed check is said', async (t) => {
  const { home } = workplace(t);
  cached(home, '0.2.0');
  const said = [];
  const w = watch(['--no-open'], { home, env: {}, now: () => 9e12, current: '0.1.0', say: (x) => said.push(x), git: async () => ({ code: 0, err: '', out: `${'a'.repeat(40)}\trefs/tags/v0.2.0\n` }) });
  w.begin();
  await w.done();
  assert.deepEqual(said, []);
  const bad = watch(['--no-open'], { home, env: {}, now: () => 9e12 + 2 * 86_400_000, current: '0.1.0', say: (x) => said.push(x), git: async () => ({ code: 128, err: 'fatal: no route\n', out: '' }) });
  bad.begin();
  await bad.done();
  assert.match(said.join(''), /^the check for a new version failed: fatal: no route\n$/);
});
