import test from 'node:test';
import assert from 'node:assert/strict';
import { compare, isRevision, newest, parse, between, short } from '../src/update/version.js';

test('a version reads X.Y.Z or vX.Y.Z, and nothing else', () => {
  assert.deepEqual([parse('0.2.10'), parse('v1.0.0')], [[0, 2, 10], [1, 0, 0]]);
  for (const bad of ['1.0', 'v1.0.0.0', '1.0.0-rc1', 'latest', '', ' 1.0.0', '1.0.0\n', '01.0.0', '1.0.x', 'vv1.0.0', '1.0.0; reboot', null, 3]) assert.equal(parse(bad), null, String(bad));
});

test('a version of runline is a commit: 40 lower-case hex digits, named by its first 12', () => {
  const id = '804484b736a8c0ffee0123456789abcdef012345';
  assert.equal(isRevision(id), true);
  assert.equal(short(id), '804484b736a8');
  for (const bad of [id.slice(1), `${id}0`, id.toUpperCase(), ` ${id}`, `${id}\n`, '0.1.0', 'main', '', null, 40]) assert.equal(isRevision(bad), false, String(bad));
});

test('versions compare as numbers, not as text', () => {
  assert.ok(compare('0.10.0', '0.9.0') > 0);
  assert.ok(compare('0.1.0', 'v0.1.1') < 0);
  assert.equal(compare('v1.2.3', '1.2.3'), 0);
  assert.deepEqual(['0.10.0', '0.2.0', '1.0.0', '0.9.9'].sort(compare), ['0.2.0', '0.9.9', '0.10.0', '1.0.0']);
});

test('the newest of the tags of a remote is the greatest version, other tags are ignored', () => {
  assert.equal(newest(['v0.1.0', 'v0.10.0', 'v0.9.0', 'nightly', 'v1.0.0-rc1', 'release-2']), '0.10.0');
  assert.equal(newest(['nightly']), null);
  assert.equal(newest([]), null);
});

const LOG = `# Changelog

Some words before.

## 0.3.0 (2027-01-03)

Third.

- c

## 0.2.0 (2027-01-02)

Second.

## 0.1.0 (2027-01-01)

First.
`;

test('the sections between two versions, newest first, the older one excluded', () => {
  assert.deepEqual(between(LOG, '0.1.0', '0.3.0').map((s) => s.version), ['0.3.0', '0.2.0']);
  assert.equal(between(LOG, '0.1.0', '0.3.0')[0].text, '## 0.3.0 (2027-01-03)\n\nThird.\n\n- c');
  assert.deepEqual(between(LOG, '0.2.0', '0.2.0'), []);
  assert.deepEqual(between(LOG, '0.0.0', '0.1.0').map((s) => s.version), ['0.1.0']);
});

test('going back gives the sections that are left behind, and a log without sections gives none', () => {
  assert.deepEqual(between(LOG, '0.3.0', '0.1.0').map((s) => s.version), ['0.3.0', '0.2.0']);
  assert.deepEqual(between('nothing here', '0.1.0', '0.2.0'), []);
  assert.deepEqual(between('## not a version\n## 0.1.0\n', '0.0.0', '0.1.0').map((s) => s.version), ['0.1.0']);
});
