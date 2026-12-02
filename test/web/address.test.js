import test from 'node:test';
import assert from 'node:assert/strict';
import { readAddress, writeAddress } from '../../src/web/model/address.js';

const full = { agent: 'demo:a b', attempt: 'demo:a.1', plan: null, text: 'tide & map', looks: ['cut', 'done'], run: 'demo:r', only: 'forge', machine: 'mac', view: { span: 1_800_000, end: 99 }, project: 'crm', open: ['plans', 'timeline'], agents: 'stuck' };

test('what is chosen survives the address', () => {
  assert.deepEqual(readAddress(writeAddress(full)), full);
  const bare = { agent: null, attempt: null, plan: null, text: '', looks: [], run: null, only: null, machine: null, view: null, project: null, open: [], agents: 'all' };
  assert.equal(writeAddress(bare), '');
  assert.deepEqual(readAddress(''), bare);
  assert.deepEqual(readAddress(writeAddress({ ...bare, view: { span: null, end: null } })).view, { span: null, end: null });
});

test('the project is kept in the address, so that a link opens the same one', () => {
  assert.equal(writeAddress({ looks: [], project: 'crm', plan: 'openspec-crm:maps' }), '#p=crm&plan=openspec-crm%3Amaps');
  assert.equal(readAddress('#p=crm').project, 'crm');
  assert.equal(readAddress('#p=').project, null);
});

test('an address made by hand cannot break the page', () => {
  assert.deepEqual(readAddress('#show=cut,evil&span=-4&end=x').looks, ['cut']);
  for (const bad of ['#span=NaN', '#span=-4', '#span=1e99', '#%%%', '#span=60000&end=-1']) assert.ok(readAddress(bad).view === null || readAddress(bad).view.span > 0, bad);
});
