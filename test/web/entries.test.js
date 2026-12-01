import test from 'node:test';
import assert from 'node:assert/strict';
import { joinEntries } from '../../src/web/model/entries.js';

const e = (id, more) => ({ id, ok: null, ...more });

test('a newer page replaces what it repeats and adds the rest at the end', () => {
  assert.deepEqual(joinEntries([e('1'), e('2')], [e('2', { ok: true }), e('3')]).map((x) => [x.id, x.ok]), [['1', null], ['2', true], ['3', null]]);
});
test('an earlier page goes before', () => {
  assert.deepEqual(joinEntries([e('1'), e('2')], [e('3')]).map((x) => x.id), ['1', '2', '3']);
});
test('pages too far apart do not pretend to be whole', () => {
  assert.deepEqual(joinEntries([e('1')], [e('8')], { whole: false }).map((x) => x.id), ['8']);
});
