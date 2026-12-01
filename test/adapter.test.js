import test from 'node:test';
import assert from 'node:assert/strict';
import { readSource } from '../src/adapter.js';

const ctx = { root: '/nowhere', home: '/nowhere', now: () => 5000 };
const snapshot = { schema: 1, source: { id: 'acme', label: 'Acme', status: 'ok', readAt: 5000 }, agents: [{ id: 'acme:a', label: 'a' }] };
const adapter = (more = {}) => ({ id: 'acme', label: 'Acme', detect: async () => true, read: async () => snapshot, ...more });

test('a good read is given as it is', async () => {
  assert.deepEqual(await readSource(adapter(), ctx), snapshot);
});

test('nothing detected is an absent source and read is not called', async () => {
  const got = await readSource(adapter({ detect: () => false, read: () => assert.fail('read') }), ctx);
  assert.deepEqual([got.source.id, got.source.status, got.agents], ['acme', 'absent', undefined]);
});

test('a failing adapter gives a source in error, never a throw', async () => {
  for (const bad of [
    { read: async () => { throw new Error('boom\nsecond line'); } },
    { read: () => { throw new Error('boom'); } },
    { detect: () => { throw new Error('boom'); } },
    { read: () => { throw 'boom'; } },
  ]) {
    const got = await readSource(adapter(bad), ctx);
    assert.deepEqual(got.source, { id: 'acme', label: 'Acme', status: 'error', error: 'boom', readAt: 5000 });
  }
});

test('after a failure the last good data stays, marked in error, with the time it was read', async () => {
  const got = await readSource(adapter({ read: async () => { throw new Error('boom'); } }), { ...ctx, now: () => 9000 }, { previous: snapshot });
  assert.deepEqual(got.agents, snapshot.agents);
  assert.deepEqual([got.source.status, got.source.error, got.source.readAt], ['error', 'boom', 5000]);
});

test('a snapshot that cannot be trusted is an error', async () => {
  for (const bad of [null, { ...snapshot, schema: 2 }, { ...snapshot, source: { ...snapshot.source, id: 'other' } }]) {
    assert.equal((await readSource(adapter({ read: async () => bad }), ctx)).source.status, 'error');
  }
});

test('an adapter that hangs is told to stop and shown in error', async () => {
  let signal;
  const got = await readSource(adapter({ read: (c) => { signal = c.signal; return new Promise(() => {}); } }), ctx, { timeoutMs: 20 });
  assert.match(got.source.error, /20 ms/);
  assert.equal(signal.aborted, true);
});
