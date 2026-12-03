// The doorbell of a loop: it sleeps its period, or less when something it waits for happens.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeClock } from './fakes/clock.js';
import { createWake, listenWake, ringAt } from '../../src/work/wake.js';

const settled = async (promise) => {
  let done = false;
  promise.then(() => {
    done = true;
  });
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve));
  return done;
};

test('a wait lasts its period when nothing rings', async () => {
  const clock = fakeClock();
  const wake = createWake(clock);
  const waiting = wake.wait(3_000);
  assert.equal(await settled(waiting), false);
  await clock.advance(2_999);
  assert.equal(await settled(waiting), false);
  await clock.advance(1);
  assert.equal(await waiting, 'period');
});

test('a ring ends the wait at once, and a ring while no one waits ends the next wait at once: none is lost', async () => {
  const clock = fakeClock();
  const wake = createWake(clock);
  const waiting = wake.wait(3_000);
  wake.ring('merge');
  assert.equal(await waiting, 'merge');
  wake.ring('sync');
  wake.ring('ctl');
  assert.equal(await wake.wait(3_000), 'sync', 'rung during the tick: the next wait does not sleep');
  assert.equal(await settled(wake.wait(3_000)), false, 'two rings while busy make one early wake, not two');
});

test('an abort ends the wait', async () => {
  const clock = fakeClock();
  const wake = createWake(clock);
  const stop = new AbortController();
  const waiting = wake.wait(3_000, stop.signal);
  stop.abort();
  assert.equal(await waiting, 'stopped');
});

test('another process rings through the socket beside the state; no listener, no error and no wait', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'wake-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'wake.sock');
  await ringAt(path); // nobody listens: nothing happens
  writeFileSync(path, ''); // a stale file left by a process that died
  const clock = fakeClock();
  const wake = createWake(clock);
  const listener = await listenWake(path, wake.ring);
  t.after(() => listener.close());
  const waiting = wake.wait(3_000);
  await ringAt(path);
  assert.equal(await waiting, 'socket');
});
