import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DAY, cachePath, currentVersion, latestOf, noticeOf, readCache, readNotice, refresh, sourceOf } from '../src/update/check.js';
import { workplace } from './places.js';
import { release } from './update-places.js';

const NOW = 1_800_000_000_000;
const noGit = () => { throw new Error('git must not run'); };
const saying = (out, code = 0, err = '') => async (cwd, args) => ({ code, out, err, seen: args });
const tags = (...names) => names.map((n, i) => `${String(i).repeat(40)}\trefs/tags/${n}\n`).join('');

test('the source is RUNLINE_SOURCE, else the repository of package.json', () => {
  assert.equal(sourceOf({ RUNLINE_SOURCE: '/srv/runline.git' }), '/srv/runline.git');
  assert.equal(sourceOf({}), 'https://github.com/loic001/runline.git');
  assert.equal(sourceOf({ RUNLINE_SOURCE: '' }), 'https://github.com/loic001/runline.git');
  assert.match(currentVersion(), /^\d+\.\d+\.\d+$/);
});

test('the latest version is the greatest tag vX.Y.Z of the source, asked with one ls-remote of tags', async () => {
  let seen;
  const git = async (cwd, args) => { seen = args; return { code: 0, err: '', out: tags('v0.9.0', 'v0.10.0', 'nightly', 'v1.0.0-rc1') }; };
  assert.equal(await latestOf('/s.git', { git }), '0.10.0');
  assert.deepEqual(seen, ['ls-remote', '--tags', '--refs', '--', '/s.git']);
  assert.equal(await latestOf('/s.git', { git: saying('') }), null);
  await assert.rejects(latestOf('/s.git', { git: saying('', 128, 'fatal: no such repository\n') }), /no such repository/);
  await assert.rejects(latestOf('/s.git', { git: async () => { throw new Error('spawn git ENOENT'); } }), /git/);
});

test('a notice is { current, latest } only when the latest is newer', () => {
  assert.deepEqual(noticeOf({ checkedAt: 1, latest: '0.2.0' }, '0.1.0'), { current: '0.1.0', latest: '0.2.0' });
  assert.equal(noticeOf({ checkedAt: 1, latest: '0.1.0' }, '0.1.0'), null);
  assert.equal(noticeOf({ checkedAt: 1, latest: '0.0.9' }, '0.1.0'), null);
  assert.equal(noticeOf({ checkedAt: 1, latest: null }, '0.1.0'), null);
  assert.equal(noticeOf(null, '0.1.0'), null);
});

test('the cache is read, never trusted: anything odd is no cache', (t) => {
  const { home } = workplace(t);
  assert.equal(readCache(home), null);
  mkdirSync(join(home, '.runline'));
  for (const text of ['', '{', '[]', 'null', '{"checkedAt":"x","latest":"0.2.0"}', '{"checkedAt":1,"latest":"rm -rf"}', '{"checkedAt":1}']) {
    writeFileSync(cachePath(home), text);
    assert.equal(readCache(home), null, text);
  }
  writeFileSync(cachePath(home), '{"checkedAt":5,"latest":"0.2.0","extra":1}');
  assert.deepEqual(readCache(home), { checkedAt: 5, latest: '0.2.0' });
  writeFileSync(cachePath(home), '{"checkedAt":5,"latest":null,"failed":true}');
  assert.deepEqual(readCache(home), { checkedAt: 5, latest: null, failed: true });
});

test('a one-shot command only reads: the cache gives the notice, nothing is written, git never runs', (t) => {
  const { home } = workplace(t);
  assert.equal(readNotice({ home, env: {}, current: '0.1.0' }), null);
  assert.equal(existsSync(join(home, '.runline')), false);
  mkdirSync(join(home, '.runline'));
  writeFileSync(cachePath(home), '{"checkedAt":5,"latest":"0.2.0"}');
  assert.deepEqual(readNotice({ home, env: {}, current: '0.1.0' }), { current: '0.1.0', latest: '0.2.0' });
  assert.equal(readNotice({ home, env: { RUNLINE_UPDATE_CHECK: 'off' }, current: '0.1.0' }), null);
});

test('a refresh asks once, keeps the answer, and does not ask again within a day', async (t) => {
  const { home } = workplace(t);
  let asked = 0;
  const git = async () => { asked += 1; return { code: 0, err: '', out: tags('v0.1.0', 'v0.2.0') }; };
  const first = await refresh({ home, env: {}, now: () => NOW, current: '0.1.0', source: '/s.git', git });
  assert.deepEqual([asked, first.notice, JSON.parse(readFileSync(cachePath(home), 'utf8'))], [1, { current: '0.1.0', latest: '0.2.0' }, { checkedAt: NOW, latest: '0.2.0' }]);
  const again = await refresh({ home, env: {}, now: () => NOW + DAY - 1, current: '0.1.0', source: '/s.git', git });
  assert.deepEqual([asked, again.notice], [1, { current: '0.1.0', latest: '0.2.0' }]);
  await refresh({ home, env: {}, now: () => NOW + DAY, current: '0.1.0', source: '/s.git', git });
  assert.equal(asked, 2);
});

test('a cache dated in the future is not believed', async (t) => {
  const { home } = workplace(t);
  mkdirSync(join(home, '.runline'));
  writeFileSync(cachePath(home), JSON.stringify({ checkedAt: NOW + 10 * DAY, latest: '9.9.9' }));
  const got = await refresh({ home, env: {}, now: () => NOW, current: '0.1.0', source: '/s.git', git: saying(tags('v0.1.0')) });
  assert.deepEqual([got.notice, readCache(home).latest], [null, '0.1.0']);
});

test('RUNLINE_UPDATE_CHECK=off asks nothing and writes nothing', async (t) => {
  const { home } = workplace(t);
  const got = await refresh({ home, env: { RUNLINE_UPDATE_CHECK: 'off' }, now: () => NOW, current: '0.1.0', source: '/s.git', git: noGit });
  assert.deepEqual([got.notice, existsSync(join(home, '.runline'))], [null, false]);
});

test('a check that fails never throws: it is kept as failed, said, and tried again the next day', async (t) => {
  const { home } = workplace(t);
  mkdirSync(join(home, '.runline'));
  writeFileSync(cachePath(home), JSON.stringify({ checkedAt: NOW - 2 * DAY, latest: '0.2.0' }));
  let asked = 0;
  const git = async () => { asked += 1; return { code: 128, out: '', err: 'fatal: unable to access\n' }; };
  const got = await refresh({ home, env: {}, now: () => NOW, current: '0.1.0', source: '/s.git', git });
  assert.match(got.error, /unable to access/);
  assert.deepEqual(got.notice, { current: '0.1.0', latest: '0.2.0' }, 'the last known answer is kept');
  assert.deepEqual(JSON.parse(readFileSync(cachePath(home), 'utf8')), { checkedAt: NOW, latest: '0.2.0', failed: true });
  await refresh({ home, env: {}, now: () => NOW + DAY - 1, current: '0.1.0', source: '/s.git', git });
  assert.equal(asked, 1);
  await refresh({ home, env: {}, now: () => NOW + DAY, current: '0.1.0', source: '/s.git', git });
  assert.equal(asked, 2);
});

test('a home that cannot be written does not stop a check', async (t) => {
  const { home } = workplace(t);
  writeFileSync(join(home, '.runline'), 'a file where the folder should be');
  const got = await refresh({ home, env: {}, now: () => NOW, current: '0.1.0', source: '/s.git', git: saying(tags('v0.2.0')) });
  assert.deepEqual(got.notice, { current: '0.1.0', latest: '0.2.0' });
});

test('against a real repository with tags, and a source that does not exist', async (t) => {
  const { home, top } = workplace(t);
  const { source } = release(top, ['0.1.0', '0.2.0']);
  const got = await refresh({ home, env: {}, now: () => NOW, current: '0.1.0', source });
  assert.deepEqual(got.notice, { current: '0.1.0', latest: '0.2.0' });
  const none = await refresh({ home: workplace(t).home, env: {}, now: () => NOW, current: '0.1.0', source: join(top, 'missing.git') });
  assert.ok(none.error);
  assert.equal(none.notice, null);
});

test('with `force` the day does not count, and a check asked for is made even when the automatic one is off', async (t) => {
  const { home } = workplace(t);
  await refresh({ home, env: {}, now: () => NOW, current: '0.1.0', source: '/s.git', git: saying(tags('v0.2.0')) });
  const got = await refresh({ home, env: { RUNLINE_UPDATE_CHECK: 'off' }, now: () => NOW + 1, current: '0.1.0', source: '/s.git', git: saying(tags('v0.3.0')), force: true });
  assert.deepEqual(got.notice, { current: '0.1.0', latest: '0.3.0' });
});
