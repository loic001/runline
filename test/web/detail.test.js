import test from 'node:test';
import assert from 'node:assert/strict';
import { createDetail } from '../../src/web/detail.js';

const entry = (n, more) => ({ id: `d:e${n}`, title: `step ${n}`, ok: true, more: true, ...more });
function setup(answers) {
  let held = null;
  const asked = [];
  const detail = createDetail({
    get: async (path) => { asked.push(path); const a = answers[path]; return typeof a === 'function' ? a() : a ?? { status: 404 }; },
    read: () => held, write: (d) => { held = d; },
  });
  return { detail, asked, held: () => held };
}
const ok = (body) => ({ status: 200, body });
const agent = ok({ schema: 1, agent: { id: 'd:a' }, attempts: [{ id: 'd:a.1' }, { id: 'd:a.2' }] });
const A = '../api/agents/d%3Aa', L = '../api/attempts/d%3Aa.2/activity';
const page = (entries, earlier = null) => ok({ schema: 1, available: true, entries, earlier, skipped: 0 });

test('opening an agent shows its last attempt and the log of it', async () => {
  const { detail, held } = setup({ [A]: agent, [L]: page([entry(1)]) });
  const opening = detail.open('d:a', null);
  assert.equal(held().status, 'loading');
  await opening;
  assert.deepEqual([held().status, held().attemptId, held().log.status, held().log.entries.length], ['ok', 'd:a.2', 'ok', 1]);
});

test('the attempt of the address is kept when it exists', async () => {
  const { detail, held } = setup({ [A]: agent, '../api/attempts/d%3Aa.1/activity': page([]) });
  await detail.open('d:a', 'd:a.1');
  assert.equal(held().attemptId, 'd:a.1');
  const other = setup({ [A]: agent, [L]: page([]) });
  await other.detail.open('d:a', 'd:gone');
  assert.equal(other.held().attemptId, 'd:a.2');
});

test('gone, unreadable, refused: each is said, nothing is invented', async () => {
  for (const [status, said] of [[404, 'gone'], [502, 'error'], [401, 'locked'], [0, 'error']]) {
    const { detail, held } = setup({ [A]: { status } });
    await detail.open('d:a', null);
    assert.equal(held().status, said);
  }
  const { detail, held } = setup({ [A]: agent, [L]: { status: 502 } });
  await detail.open('d:a', null);
  assert.deepEqual([held().status, held().log.status], ['ok', 'error']);
});

test('a slow answer for a closed agent changes nothing', async () => {
  let give;
  const { detail, held } = setup({ [A]: () => new Promise((r) => { give = r; }) });
  const opening = detail.open('d:a', null);
  detail.close();
  give(agent);
  await opening;
  assert.equal(held(), null);
});

test('refresh adds what is new, keeps what is open, and stays quiet while it loads', async () => {
  const answers = { [A]: agent, [L]: page([entry(1), entry(2, { ok: null })]), '../api/attempts/d%3Aa.2/entries/d%3Ae1': ok({ schema: 1, input: 'in', output: 'out' }) };
  const { detail, held, asked } = setup(answers);
  await detail.open('d:a', null);
  await detail.toggle('d:e1');
  assert.deepEqual(held().opened['d:e1'], { status: 'ok', input: 'in', output: 'out' });
  answers[L] = page([entry(2), entry(3)], 'd:e2');
  await detail.refresh();
  assert.deepEqual(held().log.entries.map((e) => [e.id, e.ok]), [['d:e1', true], ['d:e2', true], ['d:e3', true]]);
  assert.equal(held().log.earlier, null, 'the first page is already here');
  assert.ok(held().opened['d:e1']);
  answers[L] = { status: 502 };
  await detail.refresh();
  assert.deepEqual([held().log.status, held().log.entries.length], ['error', 3]);
  await detail.toggle('d:e1');
  assert.equal(held().opened['d:e1'], undefined);
  assert.equal(asked.filter((p) => p.includes('/entries/')).length, 1);
});

test('two refreshes at once ask once', async () => {
  const { detail, asked } = setup({ [A]: agent, [L]: page([]) });
  await detail.open('d:a', null);
  asked.length = 0;
  await Promise.all([detail.refresh(), detail.refresh()]);
  assert.equal(asked.length, 2);
});

test('an entry opened while it was running is asked again when it ends', async () => {
  const E = '../api/attempts/d%3Aa.2/entries/d%3Ae1';
  const answers = { [A]: agent, [L]: page([entry(1, { ok: null })]), [E]: ok({ schema: 1, input: 'in', output: null }) };
  const { detail, held } = setup(answers);
  await detail.open('d:a', null);
  await detail.toggle('d:e1');
  answers[L] = page([entry(1)]);
  answers[E] = ok({ schema: 1, input: 'in', output: 'late' });
  await detail.refresh();
  assert.equal(held().opened['d:e1'].output, 'late');
});

test('earlier entries go before, as far as the source keeps them', async () => {
  const { detail, held } = setup({ [A]: agent, [L]: page([entry(3)], 'd:e3'), [`${L}?before=d%3Ae3`]: page([entry(1), entry(2)]) });
  await detail.open('d:a', null);
  assert.equal(held().log.earlier, 'd:e3');
  await detail.earlier();
  assert.deepEqual([held().log.entries.map((e) => e.id), held().log.earlier], [['d:e1', 'd:e2', 'd:e3'], null]);
});

test('an entry that cannot be read says so', async () => {
  const { detail, held } = setup({ [A]: agent, [L]: page([entry(1)]) });
  await detail.open('d:a', null);
  await detail.toggle('d:e1');
  assert.equal(held().opened['d:e1'].status, 'gone');
});

test('all entries are opened at once, those already open are kept, and closed at once', async () => {
  const E = (n) => `../api/attempts/d%3Aa.2/entries/d%3Ae${n}`;
  const answers = { [A]: agent, [L]: page([entry(1), entry(2), entry(3, { more: false })]) };
  for (const n of [1, 2]) answers[E(n)] = ok({ schema: 1, input: `in ${n}`, output: '' });
  const { detail, held, asked } = setup(answers);
  await detail.open('d:a', null);
  await detail.toggle('d:e1');
  await detail.openAll(['d:e1', 'd:e2']);
  assert.deepEqual([held().opened['d:e1'].input, held().opened['d:e2'].input], ['in 1', 'in 2']);
  assert.equal(asked.filter((p) => p.includes('/entries/')).length, 2);
  detail.closeAll();
  assert.deepEqual(held().opened, {});
});
