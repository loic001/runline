// The coordinator lock (task 3.2): one coordinator per fleet, the second names the holder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Held, takeLock } from '../../src/work/lock.js';

const fresh = () => join(mkdtempSync(join(tmpdir(), 'runline-lock-')), 'coordinator.lock');
const alive = (pids) => (pid) => pids.includes(pid);

test('a second coordinator is refused, naming the machine and process that hold the lock', () => {
  const path = fresh();
  const first = takeLock(path, { machine: 'alpha', pid: 101, now: 7, alive: alive([101, 202]) });
  assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.throws(() => takeLock(path, { machine: 'alpha', pid: 202, now: 8, alive: alive([101, 202]) }), (error) => {
    assert.ok(error instanceof Held);
    assert.deepEqual(error.holder, { machine: 'alpha', pid: 101, startedAt: 7 });
    assert.match(error.message, /alpha, pid 101/);
    return true;
  });
  first.release();
  assert.equal(existsSync(path), false);
  takeLock(path, { machine: 'alpha', pid: 202, now: 9, alive: alive([202]) }).release();
});

test('a lock whose process is dead on this machine is stale and taken over', () => {
  const path = fresh();
  takeLock(path, { machine: 'alpha', pid: 101, now: 7, alive: alive([101]) });
  const second = takeLock(path, { machine: 'alpha', pid: 202, now: 8, alive: alive([202]) });
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), { machine: 'alpha', pid: 202, startedAt: 8 });
  second.release();
});

test('a lock written by another machine is never judged stale from here', () => {
  const path = fresh();
  writeFileSync(path, JSON.stringify({ machine: 'beta', pid: 101, startedAt: 7 }));
  assert.throws(() => takeLock(path, { machine: 'alpha', pid: 202, now: 8, alive: () => false }), Held);
});

test('a lock that cannot be read is held, by an unknown holder, and kept', () => {
  const path = fresh();
  writeFileSync(path, 'half a wri');
  assert.throws(() => takeLock(path, { machine: 'alpha', pid: 202, now: 8, alive: () => false }), /unknown/);
  assert.equal(readFileSync(path, 'utf8'), 'half a wri');
});

test('release leaves a lock that is no longer its own', () => {
  const path = fresh();
  const first = takeLock(path, { machine: 'alpha', pid: 101, now: 7, alive: alive([101]) });
  takeLock(path, { machine: 'alpha', pid: 202, now: 8, alive: alive([202]) });
  first.release();
  assert.equal(JSON.parse(readFileSync(path, 'utf8')).pid, 202);
});
