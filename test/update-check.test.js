import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { EVERY, cachePath, currentRevision, latestOf, noticeOf, readCache, readNotice, refresh, sourceOf } from '../src/update/check.js';
import { workplace } from './places.js';
import { branch } from './update-places.js';

const NOW = 1_800_000_000_000;
const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const C = 'c'.repeat(40);
const noGit = () => { throw new Error('git must not run'); };
const saying = (out, code = 0, err = '') => async () => ({ code, out, err });
const head = (id) => `${id}\trefs/heads/stable\n`;

test('the source is RUNLINE_SOURCE, else the repository of package.json', () => {
  assert.equal(sourceOf({ RUNLINE_SOURCE: '/srv/runline.git' }), '/srv/runline.git');
  assert.equal(sourceOf({}), 'https://github.com/loic001/runline.git');
  assert.equal(sourceOf({ RUNLINE_SOURCE: '' }), 'https://github.com/loic001/runline.git');
  assert.equal(EVERY, 5 * 60 * 1000);
});

test('the commit of this runline is its REVISION file; a clone, or anything odd in it, has none', (t) => {
  const { folder } = workplace(t);
  const copy = folder('copy');
  assert.equal(currentRevision(copy), null);
  writeFileSync(join(copy, 'REVISION'), `${A}\n`);
  assert.equal(currentRevision(copy), A);
  for (const text of ['', 'main', A.slice(1), A.toUpperCase(), `${A}x`]) {
    writeFileSync(join(copy, 'REVISION'), text);
    assert.equal(currentRevision(copy), null, text);
  }
});

test('the latest is the head of main of the source, asked with one ls-remote of that branch', async () => {
  let seen;
  const git = async (cwd, args) => { seen = args; return { code: 0, err: '', out: head(B) }; };
  assert.equal(await latestOf('/s.git', { git }), B);
  assert.deepEqual(seen, ['ls-remote', '--', '/s.git', 'refs/heads/stable']);
  await assert.rejects(latestOf('/s.git', { git: saying('') }), /\/s\.git has no branch stable/);
  await assert.rejects(latestOf('/s.git', { git: saying('', 128, 'fatal: no such repository\n') }), /no such repository/);
  await assert.rejects(latestOf('/s.git', { git: async () => { throw new Error('spawn git ENOENT'); } }), /git/);
});

test('a notice is { current, latest } only when main moved past a known install', () => {
  assert.deepEqual(noticeOf({ checkedAt: 1, latest: B }, A), { current: 'aaaaaaaaaaaa', latest: 'bbbbbbbbbbbb' });
  assert.equal(noticeOf({ checkedAt: 1, latest: A }, A), null);
  assert.equal(noticeOf({ checkedAt: 1, latest: null }, A), null);
  assert.equal(noticeOf(null, A), null);
  assert.equal(noticeOf({ checkedAt: 1, latest: B }, null), null, 'a clone is told nothing');
});

test('the cache is read, never trusted: anything odd is no cache', (t) => {
  const { home } = workplace(t);
  assert.equal(readCache(home), null);
  mkdirSync(join(home, '.runline'));
  for (const text of ['', '{', '[]', 'null', `{"checkedAt":"x","latest":"${A}"}`, '{"checkedAt":1,"latest":"rm -rf"}', '{"checkedAt":1,"latest":"0.2.0"}', '{"checkedAt":1}']) {
    writeFileSync(cachePath(home), text);
    assert.equal(readCache(home), null, text);
  }
  writeFileSync(cachePath(home), `{"checkedAt":5,"latest":"${A}","extra":1}`);
  assert.deepEqual(readCache(home), { checkedAt: 5, latest: A });
  writeFileSync(cachePath(home), '{"checkedAt":5,"latest":null,"failed":true}');
  assert.deepEqual(readCache(home), { checkedAt: 5, latest: null, failed: true });
});

test('a one-shot command only reads: the cache gives the notice, nothing is written, git never runs', (t) => {
  const { home } = workplace(t);
  assert.equal(readNotice({ home, env: {}, current: A }), null);
  assert.equal(existsSync(join(home, '.runline')), false);
  mkdirSync(join(home, '.runline'));
  writeFileSync(cachePath(home), JSON.stringify({ checkedAt: 5, latest: B }));
  assert.deepEqual(readNotice({ home, env: {}, current: A }), { current: 'aaaaaaaaaaaa', latest: 'bbbbbbbbbbbb' });
  assert.equal(readNotice({ home, env: { RUNLINE_UPDATE_CHECK: 'off' }, current: A }), null);
});

test('a refresh asks once, keeps the answer, and does not ask again within 5 minutes', async (t) => {
  const { home } = workplace(t);
  let asked = 0;
  const git = async () => { asked += 1; return { code: 0, err: '', out: head(B) }; };
  const ask = (at, more = {}) => refresh({ home, env: {}, now: () => at, current: A, source: '/s.git', git, ...more });
  const first = await ask(NOW);
  assert.deepEqual([asked, first.latest, first.notice?.latest, JSON.parse(readFileSync(cachePath(home), 'utf8'))], [1, B, 'bbbbbbbbbbbb', { checkedAt: NOW, latest: B }]);
  const again = await ask(NOW + EVERY - 1);
  assert.deepEqual([asked, again.latest, again.notice?.latest], [1, B, 'bbbbbbbbbbbb']);
  await ask(NOW + EVERY);
  assert.equal(asked, 2);
  await ask(NOW + EVERY + 10, { every: 10 });
  assert.equal(asked, 3, '`every` is the time between two checks');
});

test('a cache dated in the future is not believed', async (t) => {
  const { home } = workplace(t);
  mkdirSync(join(home, '.runline'));
  writeFileSync(cachePath(home), JSON.stringify({ checkedAt: NOW + 10 * EVERY, latest: C }));
  const got = await refresh({ home, env: {}, now: () => NOW, current: A, source: '/s.git', git: saying(head(A)) });
  assert.deepEqual([got.notice, got.latest, readCache(home).latest], [null, A, A]);
});

test('RUNLINE_UPDATE_CHECK=off asks nothing and writes nothing', async (t) => {
  const { home } = workplace(t);
  const got = await refresh({ home, env: { RUNLINE_UPDATE_CHECK: 'off' }, now: () => NOW, current: A, source: '/s.git', git: noGit });
  assert.deepEqual([got.notice, got.latest, existsSync(join(home, '.runline'))], [null, null, false]);
});

test('a check that fails never throws: it is kept as failed, said, and tried again 5 minutes later', async (t) => {
  const { home } = workplace(t);
  mkdirSync(join(home, '.runline'));
  writeFileSync(cachePath(home), JSON.stringify({ checkedAt: NOW - 2 * EVERY, latest: B }));
  let asked = 0;
  const git = async () => { asked += 1; return { code: 128, out: '', err: 'fatal: unable to access\n' }; };
  const got = await refresh({ home, env: {}, now: () => NOW, current: A, source: '/s.git', git });
  assert.match(got.error, /^the check for a new version failed: fatal: unable to access$/);
  assert.deepEqual([got.latest, got.notice?.latest], [B, 'bbbbbbbbbbbb'], 'the last known answer is kept');
  assert.deepEqual(JSON.parse(readFileSync(cachePath(home), 'utf8')), { checkedAt: NOW, latest: B, failed: true });
  await refresh({ home, env: {}, now: () => NOW + EVERY - 1, current: A, source: '/s.git', git });
  assert.equal(asked, 1);
  await refresh({ home, env: {}, now: () => NOW + EVERY, current: A, source: '/s.git', git });
  assert.equal(asked, 2);
});

test('a home that cannot be written does not stop a check', async (t) => {
  const { home } = workplace(t);
  writeFileSync(join(home, '.runline'), 'a file where the folder should be');
  const got = await refresh({ home, env: {}, now: () => NOW, current: A, source: '/s.git', git: saying(head(B)) });
  assert.deepEqual([got.latest, got.notice?.latest, got.error], [B, 'bbbbbbbbbbbb', undefined]);
});

test('against a real repository, and a source that does not exist', async (t) => {
  const { home, top } = workplace(t);
  const { source, commits } = branch(top, 2);
  const got = await refresh({ home, env: {}, now: () => NOW, current: commits[0], source });
  assert.deepEqual([got.latest, got.notice], [commits[1], { current: commits[0].slice(0, 12), latest: commits[1].slice(0, 12) }]);
  const none = await refresh({ home: workplace(t).home, env: {}, now: () => NOW, current: commits[0], source: join(top, 'missing.git') });
  assert.ok(none.error);
  assert.deepEqual([none.notice, none.latest], [null, null]);
});

test('with `force` the 5 minutes do not count, and a check asked for is made even when the automatic one is off', async (t) => {
  const { home } = workplace(t);
  await refresh({ home, env: {}, now: () => NOW, current: A, source: '/s.git', git: saying(head(B)) });
  const got = await refresh({ home, env: { RUNLINE_UPDATE_CHECK: 'off' }, now: () => NOW + 1, current: A, source: '/s.git', git: saying(head(C)), force: true });
  assert.deepEqual([got.latest, got.notice?.latest], [C, 'cccccccccccc']);
});
