// The run state on its file (task 3.1): what the contract in contracts/state.test.js does not
// say. The file is private, a file of another schema is refused, two handles on one file see
// each other's writes, and a lost file is rebuilt from the attempt branches.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openState, rebuild } from '../../src/work/state.js';

const fresh = () => join(mkdtempSync(join(tmpdir(), 'runline-state-')), 'state.db');
const SHA = (c) => c.repeat(40);

test('the state file is made readable by its owner only', () => {
  const path = fresh();
  openState(path).close();
  assert.equal(statSync(path).mode & 0o777, 0o600);
});

test('a file that is not a state of this version is refused', () => {
  const path = fresh();
  const other = new DatabaseSync(path);
  other.exec('PRAGMA user_version = 7; CREATE TABLE notes (x TEXT);');
  other.close();
  assert.throws(() => openState(path), /schema 7/);
  const junk = fresh();
  writeFileSync(junk, 'not a database at all, but long enough to be read as one by mistake');
  assert.throws(() => openState(junk));
});

test('two handles on one file see each other, as sync and the coordinator do', () => {
  const path = fresh();
  const loop = openState(path);
  const sync = openState(path);
  sync.append('inbox', { machine: 'beta', at: 5, line: '{}' });
  assert.deepEqual(loop.since('inbox', 0).map((r) => [r.seq, r.machine]), [[1, 'beta']]);
  loop.put('orders', { machine: 'beta', line: 'x' });
  assert.equal(sync.get('orders', 'beta').line, 'x');
  loop.close();
  sync.close();
});

test('a transaction inside a transaction is one transaction', () => {
  const state = openState(':memory:');
  assert.throws(() => state.transaction(() => {
    state.put('meta', { name: 'a', value: 1 });
    state.transaction(() => state.put('meta', { name: 'b', value: 2 }));
    throw new Error('crash');
  }), /crash/);
  assert.deepEqual(state.list('meta'), []);
});

test('a lost state is rebuilt from the attempt branches: the newest attempt of each item is known, nothing else', () => {
  const state = openState(':memory:');
  rebuild(state, {
    now: 50,
    branches: [
      { project: 'atlas', branch: 'run/billing/2.2/a1', head: SHA('a') },
      { project: 'atlas', branch: 'run/billing/2.2/a3', head: SHA('c') },
      { project: 'atlas', branch: 'run/search/1.1/a2', head: SHA('d') },
      { project: 'atlas', branch: 'main', head: SHA('e') },
      { project: 'harbour', branch: 'run/docs/4/a1', head: SHA('f') },
    ],
  });
  const branches = state.get('meta', 'branches');
  assert.equal(branches.at, 50);
  assert.deepEqual(branches.items, {
    'atlas/billing/2.2': { n: 3, head: SHA('c') },
    'atlas/search/1.1': { n: 2, head: SHA('d') },
    'harbour/docs/4': { n: 1, head: SHA('f') },
  });
  rebuild(state, { now: 60, branches: [] });
  assert.equal(state.get('meta', 'branches').at, 50, 'a state that holds the branches is not rebuilt again');
});

test('prune with a seq keeps what was not applied yet, however old', () => {
  const state = openState(':memory:');
  for (const at of [1, 2, 3]) state.append('inbox', { machine: 'beta', at, line: '{}' });
  assert.equal(state.prune('inbox', 10, 2), 2);
  assert.deepEqual(state.since('inbox', 0).map((r) => r.at), [3]);
  state.close();
});
