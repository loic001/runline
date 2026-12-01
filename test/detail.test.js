import test from 'node:test';
import assert from 'node:assert/strict';
import { createDetail } from '../src/server/detail.js';

const KEY = `sk_live_${'a1B2'.repeat(6)}`;
const entries = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => ({ id: `acme:e${from + i}`, title: `entry ${from + i}` }));

function setup(more = {}) {
  const asked = [];
  const acme = {
    id: 'acme', label: 'Acme',
    activity: async (ctx, id) => { asked.push(['activity', id]); return entries(1, 120); },
    entry: async (ctx, id, entryId) => { asked.push(['entry', id, entryId]); return { input: `curl -H "Authorization: Bearer ${KEY}"`, output: 'ok' }; },
    ...more,
  };
  const state = {
    agents: [{ id: 'acme:a', label: 'a' }, { id: 'mute:a', label: 'b' }],
    attempts: [{ id: 'acme:t1', agentId: 'acme:a', asked: 'do it' }, { id: 'acme:t2', agentId: 'acme:a' }, { id: 'mute:t', agentId: 'mute:a' }],
  };
  const board = { current: () => ({ state }) };
  return { asked, state, detail: createDetail(board, [acme, { id: 'mute', label: 'Mute' }], { root: '/', home: '/', now: () => 1 }, { timeoutMs: 30 }) };
}

test('an agent comes with all its attempts, whole', () => {
  const { detail, state } = setup();
  assert.deepEqual(detail.agent('acme:a'), { schema: 1, agent: state.agents[0], attempts: state.attempts.slice(0, 2) });
  assert.equal(detail.agent('acme:other'), null);
});

test('the activity is given from its end, by pages', async () => {
  const { detail } = setup();
  const ids = (p) => [p.entries.length, p.entries[0].id, p.entries.at(-1).id, p.earlier];
  const one = await detail.activity('acme:t1');
  assert.deepEqual(ids(one), [50, 'acme:e71', 'acme:e120', 'acme:e71']);
  const two = await detail.activity('acme:t1', { before: one.earlier });
  assert.deepEqual(ids(two), [50, 'acme:e21', 'acme:e70', 'acme:e21']);
  const three = await detail.activity('acme:t1', { before: two.earlier });
  assert.deepEqual(ids(three), [20, 'acme:e1', 'acme:e20', null]);
});

test('entries that came since do not move the pages, and a place that went away ends them', async () => {
  let list = entries(1, 120);
  const { detail } = setup({ activity: async () => list });
  const one = await detail.activity('acme:t1');
  list = entries(40, 160);
  assert.deepEqual((await detail.activity('acme:t1', { before: one.earlier })).entries.map((e) => e.id).at(-1), 'acme:e70');
  list = entries(100, 160);
  const gone = await detail.activity('acme:t1', { before: one.earlier });
  assert.deepEqual([gone.entries, gone.earlier], [[], null]);
});

test('a place in the pages that was never given is unknown', async () => {
  const { detail } = setup();
  await detail.activity('acme:t1');
  for (const before of ['acme:e1', '', '../x']) assert.equal(await detail.activity('acme:t1', { before }), null, before);
});

test('an unknown attempt never reaches an adapter', async () => {
  const { detail, asked } = setup();
  for (const id of ['acme:t9', 'acme:a', '../../etc/passwd', '', '__proto__', 'nobody:t']) {
    assert.equal(await detail.activity(id), null);
    assert.equal(await detail.entry(id, 'acme:e1'), null);
  }
  assert.deepEqual(asked, []);
});

test('only an entry that was listed for this attempt can be opened', async () => {
  const { detail, asked } = setup();
  assert.equal(await detail.entry('acme:t1', 'acme:e120'), null);
  await detail.activity('acme:t1');
  assert.ok(await detail.entry('acme:t1', 'acme:e120'));
  assert.equal(await detail.entry('acme:t2', 'acme:e120'), null);
  assert.equal(await detail.entry('acme:t1', 'acme:e1'), null, 'not on a page given');
  assert.deepEqual(asked.filter(([what]) => what === 'entry'), [['entry', 'acme:t1', 'acme:e120']]);
});

test('an opened entry is redacted before it is cut', async () => {
  // the key sits across the cut
  const { detail } = setup({ entry: async () => ({ input: `${'x '.repeat(9_995)}${KEY}`, output: null, other: 'no' }) });
  await detail.activity('acme:t1');
  const got = await detail.entry('acme:t1', 'acme:e120');
  assert.equal(got.input.includes('sk_live'), false);
  assert.deepEqual(Object.keys(got), ['schema', 'input', 'output']);
});

test('commands and outputs given in a list do not go out, and what cannot be read is counted', async () => {
  const { detail } = setup({ activity: async () => [{ id: 'acme:e1', title: 't', input: 'rm', output: 'x' }, { id: '/etc' }] });
  const got = await detail.activity('acme:t1');
  assert.deepEqual([got.entries.length, got.skipped, 'input' in got.entries[0]], [1, 1, false]);
});

test('a source without activity says so', async () => {
  assert.deepEqual(await setup().detail.activity('mute:t'), { schema: 1, available: false, entries: [], earlier: null, skipped: 0 });
  assert.equal((await setup({ activity: async () => null }).detail.activity('acme:t1')).available, false);
});

test('an entry the source does not give, or gives wrong, is null', async () => {
  for (const entry of [async () => null, async () => ({ input: 5 }), async () => 'x', undefined]) {
    const { detail } = setup({ entry });
    await detail.activity('acme:t1');
    assert.equal(await detail.entry('acme:t1', 'acme:e120'), null);
  }
});

test('a source that hangs is told to stop', async () => {
  let signal;
  const { detail } = setup({ activity: (ctx) => { signal = ctx.signal; return new Promise(() => {}); } });
  await assert.rejects(detail.activity('acme:t1'));
  assert.equal(signal.aborted, true);
});

test('a request that goes away stops the reading', async () => {
  const { detail } = setup({ activity: () => new Promise(() => {}) });
  const gone = new AbortController();
  const reading = detail.activity('acme:t1', { signal: gone.signal });
  gone.abort();
  await assert.rejects(reading, { name: 'AbortError' });
});

test('a source that throws is a failed answer, and its methods keep their this', async () => {
  const { detail } = setup({ activity() { throw new Error(`boom ${this.id}`); } });
  await assert.rejects(detail.activity('acme:t1'), /boom acme/);
});

test('a request already gone reads nothing', async () => {
  const { detail, asked } = setup();
  await assert.rejects(detail.activity('acme:t1', { signal: AbortSignal.abort() }));
  assert.deepEqual(asked, []);
});
