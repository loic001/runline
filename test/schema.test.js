import test from 'node:test';
import assert from 'node:assert/strict';
import { SCHEMA, readSnapshot, readEntries, readEntry } from '../src/core/schema.js';

const source = { id: 'acme', label: 'Acme', status: 'ok', readAt: 1000 };
const snapshot = (more = {}) => ({ schema: SCHEMA, source, ...more });
const agent = { id: 'acme:a1', label: 'Build the dock' };

test('a minimal snapshot is valid and every list is there', () => {
  const got = readSnapshot(snapshot());
  assert.deepEqual(got.problems, []);
  assert.deepEqual(got.source, { id: 'acme', label: 'Acme', status: 'ok', error: null, skipped: 0, readAt: 1000, machine: null });
  for (const kind of ['runs', 'agents', 'attempts', 'plans', 'tasks', 'needs', 'events']) assert.deepEqual(got[kind], []);
});

test('another schema version is refused as a whole', () => {
  for (const schema of [undefined, SCHEMA + 1, String(SCHEMA)]) {
    assert.throws(() => readSnapshot({ ...snapshot(), schema }), /schema/);
  }
});

test('a snapshot without a usable source is refused as a whole', () => {
  for (const bad of [null, {}, { ...source, id: 'A B' }, { ...source, status: 'fine' }, { ...source, readAt: 'now' }, { ...source, status: 'error' }]) {
    assert.throws(() => readSnapshot(snapshot({ source: bad })), /source/);
  }
  for (const bad of [null, 'text', []]) assert.throws(() => readSnapshot(bad));
});

test('optional fields get their default and unknown fields never pass', () => {
  const got = readSnapshot(snapshot({ agents: [{ ...agent, secretStuff: 'x' }] }));
  assert.deepEqual(got.agents, [{ id: 'acme:a1', label: 'Build the dock', runId: null, phaseId: null, taskId: null, lane: null }]);
});

test('an invalid entry is dropped, counted and named; the others stay', () => {
  const got = readSnapshot(snapshot({ agents: [agent, { id: 'acme:a2' }, 'x', { ...agent, id: 'acme:a3', label: 5 }] }));
  assert.deepEqual(got.agents.map((a) => a.id), ['acme:a1']);
  assert.equal(got.source.skipped, 3);
  assert.deepEqual(got.problems, ['agents[1].label is missing', 'agents[2] is not an object', 'agents[3].label is not valid']);
});

test('skipped lines of the adapter and of the schema add up', () => {
  const got = readSnapshot(snapshot({ source: { ...source, skipped: 4 }, agents: ['x'] }));
  assert.equal(got.source.skipped, 5);
});

test('a list that is not a list is a problem, not a crash', () => {
  const got = readSnapshot(snapshot({ agents: { 0: agent } }));
  assert.deepEqual(got.agents, []);
  assert.deepEqual(got.problems, ['agents is not a list']);
  assert.equal(got.source.skipped, 1);
});

test('ids belong to their source and can never be a path', () => {
  for (const id of ['other:a1', 'a1', 'acme:', 'acme:../x', 'acme:a/b', 'acme:a..b', 'acme:a b', 'acme:a\\b', `acme:${'x'.repeat(200)}`]) {
    const got = readSnapshot(snapshot({ agents: [{ ...agent, id }] }));
    assert.equal(got.agents.length, 0, id);
  }
  assert.equal(readSnapshot(snapshot({ agents: [{ ...agent, id: 'acme:plan-1:1.2_b' }] })).agents.length, 1);
});

test('times are milliseconds or null', () => {
  const attempt = { id: 'acme:t1', agentId: 'acme:a1' };
  for (const startedAt of ['2026-01-01', NaN, -1, Infinity]) {
    assert.equal(readSnapshot(snapshot({ attempts: [{ ...attempt, startedAt }] })).attempts.length, 0);
  }
  assert.equal(readSnapshot(snapshot({ attempts: [attempt] })).attempts[0].startedAt, null);
});

test('long text is shortened, not refused', () => {
  const got = readSnapshot(snapshot({ agents: [{ ...agent, label: 'x'.repeat(5000) }] }));
  assert.equal(got.agents[0].label.length, 300);
  assert.ok(got.agents[0].label.endsWith('…'));
});

test('evidence keeps its known parts; unreadable evidence is counted on the attempt', () => {
  const got = readSnapshot(snapshot({ attempts: [{
    id: 'acme:t1', agentId: 'acme:a1',
    evidence: [
      { kind: 'result', outcome: 'done', at: 5, proof: 'journal', summary: 'ok', raw: 'x', note: '2 findings', sections: [{ title: 'Missing', text: 'a', more: 1 }] },
      { kind: 'stopped', cause: 'closed' },
      { kind: 'result', outcome: 'splendid' },
      { kind: 'finished' },
    ],
  }] }));
  assert.deepEqual(got.attempts[0].evidence, [
    { kind: 'result', at: 5, outcome: 'done', proof: 'journal', note: '2 findings', summary: 'ok', sections: [{ title: 'Missing', text: 'a' }] },
    { kind: 'stopped', at: null, cause: 'closed' },
  ]);
  assert.equal(got.attempts[0].unread, 2);
  assert.equal(got.source.skipped, 2);
});

test('evidence that is not a list is unread evidence', () => {
  const got = readSnapshot(snapshot({ attempts: [{ id: 'acme:t1', agentId: 'acme:a1', evidence: 'done' }] }));
  assert.equal(got.attempts[0].unread, 1);
});

test('an adapter cannot lower its own unread count', () => {
  const got = readSnapshot(snapshot({ attempts: [{ id: 'acme:t1', agentId: 'acme:a1', evidence: ['x'], unread: 0 }] }));
  assert.equal(got.attempts[0].unread, 1);
});

test('an adapter may report evidence it could not read itself', () => {
  const got = readSnapshot(snapshot({ attempts: [{ id: 'acme:t1', agentId: 'acme:a1', unread: 2 }] }));
  assert.equal(got.attempts[0].unread, 2);
});

test('the input is not changed', () => {
  const input = snapshot({ agents: [agent, 'x'] });
  const before = structuredClone(input);
  readSnapshot(input);
  assert.deepEqual(input, before);
});

test('an activity entry carries no command and no output', () => {
  const got = readEntries([{ id: 'acme:e1', at: 5, tool: 'Shell', title: 'Run the tests', durationMs: 900, ok: true, command: 'x', output: 'y' }, { tool: 'Shell' }]);
  assert.deepEqual(got.entries, [{ id: 'acme:e1', at: 5, tool: 'Shell', title: 'Run the tests', durationMs: 900, ok: true, more: false }]);
  assert.deepEqual(got.problems, ['entries[1].id is missing']);
});

test('one opened entry has its input and output', () => {
  assert.deepEqual(readEntry({ input: 'run', output: 'fine', other: 1 }), { input: 'run', output: 'fine' });
  assert.deepEqual(readEntry({}), { input: null, output: null });
  assert.equal(readEntry(null), null);
});

test('the outcome of a run is one of three, or not known', () => {
  const read = (outcome) => readSnapshot(snapshot({ runs: [{ id: 'acme:r', title: 'r', outcome }] }));
  assert.deepEqual(['completed', 'killed', 'failed', undefined].map((o) => read(o).runs[0].outcome), ['completed', 'killed', 'failed', null]);
  assert.equal(read('fine').runs.length, 0);
});

test('a need may carry its choices and its last answer; a bad answer drops the need', () => {
  const got = readSnapshot(snapshot({ needs: [
    { id: 'acme:n1', title: 'Lamp' },
    { id: 'acme:n2', title: 'Pier', choices: ['Yes', 'No'], answer: { text: 'Yes', at: 5 } },
    { id: 'acme:n3', title: 'Bad', choices: [1] },
    { id: 'acme:n4', title: 'Bad', answer: { text: 'x' } },
  ] }));
  assert.deepEqual(got.needs.map((n) => [n.id, n.choices, n.answer]), [['acme:n1', [], null], ['acme:n2', ['Yes', 'No'], { text: 'Yes', at: 5 }]]);
  assert.equal(got.source.skipped, 2);
});
