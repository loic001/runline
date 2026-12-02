import test from 'node:test';
import assert from 'node:assert/strict';
import { distance, nearest } from '../../src/work/core/index.js';

test('the nearest known word, or none when nothing is close', () => {
  const keys = ['version', 'project', 'integration', 'run', 'people', 'tests', 'owners', 'numbered', 'agents', 'guard'];
  assert.deepEqual([distance('blockHost', 'blockHosts'), distance('gaurd', 'guard'), distance('', 'abc'), distance('abc', 'abc')], [1, 2, 3, 0]);
  assert.deepEqual(['gaurd', 'Guard', 'test', 'peopel', 'integraton', 'agent'].map((word) => nearest(word, keys)), ['guard', 'guard', 'tests', 'people', 'integration', 'agents']);
  assert.deepEqual(['colour', 'zzz', 'rum', 'x', 'machines'].map((word) => nearest(word, keys)), [null, null, 'run', null, null]);
  assert.equal(nearest('anything', []), null);
});
