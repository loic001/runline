import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { checkAdapter, testAdapter } from '../src/testing.js';

const top = mkdtempSync(join(tmpdir(), 'runline-kit-'));
test.after(() => rmSync(top, { recursive: true }));
const folder = (name, content) => {
  const path = join(top, name);
  mkdirSync(path);
  if (content !== undefined) writeFileSync(join(path, 'notes.txt'), content);
  return path;
};
const places = { root: folder('good', 'alpha\nbeta'), emptyRoot: folder('empty'), brokenRoot: folder('broken', 'alpha\n???'), home: folder('home'), forbidden: ['CANARY'] };

/** A small correct adapter: one agent per line. */
const notes = (more = {}) => ({
  id: 'notes',
  label: 'Notes',
  detect: ({ root }) => existsSync(join(root, 'notes.txt')),
  read: async ({ root, now }) => {
    const lines = readFileSync(join(root, 'notes.txt'), 'utf8').split('\n');
    const good = lines.filter((l) => /^[a-z]+$/.test(l));
    return {
      schema: 1,
      source: { id: 'notes', label: 'Notes', status: 'ok', skipped: lines.length - good.length, readAt: now() },
      agents: good.map((l) => ({ id: `notes:${l}`, label: l })),
      attempts: good.map((l) => ({ id: `notes:t-${l}`, agentId: `notes:${l}`, startedAt: 5 })),
    };
  },
  watch: () => () => {},
  activity: async (_, id) => (id.startsWith('notes:t-') ? [{ id: 'notes:e1', title: 'Look' }] : null),
  entry: async (_, id, entryId) => (id.startsWith('notes:t-') && entryId === 'notes:e1' ? { input: 'a', output: 'b' } : null),
  ...more,
});
const reading = (change) => notes({ read: async (ctx) => change(await notes().read(ctx), ctx) });
const failed = async (adapter) => (await checkAdapter(adapter, places)).filter((r) => !r.ok).map((r) => r.rule);

test('a correct adapter passes every rule', async () => {
  assert.deepEqual(await failed(notes()), []);
});

test('only detect and read are needed', async () => {
  const { id, label, detect, read } = notes();
  assert.deepEqual(await failed({ id, label, detect, read }), []);
});

const faults = [
  ['shape', notes({ id: 'Not Good' })],
  ['shape', notes({ watch: 5 })],
  ['shape', notes({ entry: undefined, activity: 'x' })],
  ['detect', notes({ detect: () => true })],
  ['detect', notes({ detect: () => false })],
  ['detect', notes({ detect: () => { throw new Error('x'); } })],
  ['read', notes({ read: async () => { throw new Error('x'); } })],
  ['read', reading((s) => ({ ...s, schema: 2 }))],
  ['read', reading((s) => ({ ...s, source: { ...s.source, id: 'other' } }))],
  ['schema', reading((s) => ({ ...s, agents: [...s.agents, { id: 'notes:x' }] }))],
  ['schema', reading((s) => ({ ...s, needs: [{ id: 'other:x', title: 'x' }] }))],
  ['links', reading((s) => ({ ...s, agents: s.agents.slice(1) }))],
  ['links', reading((s) => ({ ...s, tasks: [{ id: 'notes:k', planId: 'notes:ghost', title: 'x', done: false }] }))],
  ['links', reading((s) => ({ ...s, agents: s.agents.map((a) => ({ ...a, runId: 'notes:ghost' })) }))],
  ['links', reading((s) => ({ ...s, agents: [...s.agents, s.agents[0]] }))],
  ['proof', reading((s) => ({ ...s, attempts: s.attempts.map((t) => ({ ...t, evidence: [{ kind: 'result', outcome: 'done' }] })) }))],
  ['stable', reading((s) => ({ ...s, agents: [{ id: `notes:${Math.random()}`.replace('0.', ''), label: 'x' }, ...s.agents] }))],
  ['read-only', reading((s, { root }) => { writeFileSync(join(root, 'left.txt'), 'x'); return s; })],
  ['read-only', reading((s, { home }) => { writeFileSync(join(home, 'left.txt'), String(Math.random())); return s; })],
  ['private', reading((s) => ({ ...s, needs: [{ id: 'notes:n', title: 'key CANARY' }] }))],
  ['private', notes({ activity: async (_, id) => (id.startsWith('notes:t-') ? [{ id: 'notes:e1', title: 'CANARY' }] : null) })],
  ['damaged', reading((s) => ({ ...s, source: { ...s.source, skipped: 0 } }))],
  ['watch', notes({ watch: () => null })],
  ['activity', notes({ activity: async () => [{ id: 'notes:e1', title: 'x' }] })],
  ['activity', notes({ activity: async (_, id) => (id.startsWith('notes:t-') ? [{ id: 'notes:e1', command: 'x' }] : null) })],
  ['activity', notes({ activity: async (_, id) => (id.startsWith('notes:t-') ? [{ title: 'x' }] : null) })],
  ['entry', notes({ entry: async () => ({ input: 'x' }) })],
  ['entry', notes({ entry: async () => { throw new Error('x'); } })],
];
for (const [i, [rule, adapter]] of faults.entries()) {
  test(`fault ${i + 1} is caught by rule ${rule}`, async () => {
    const got = await failed(adapter);
    assert.ok(got.includes(rule), `failed rules: ${got}`);
  });
}

test('a damaged folder may also be answered with an error', async () => {
  const strict = notes({ read: async (ctx) => {
    const s = await notes().read(ctx);
    if (s.source.skipped) throw new Error('damaged');
    return s;
  } });
  assert.deepEqual(await failed(strict), []);
});

testAdapter(test, notes(), places);
