import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { demoAdapters, demoState } from '../src/demo/index.js';
import { STATES } from '../src/core/index.js';
import { checkAdapter } from '../src/testing.js';

const START = 1_800_000_000_000;
const MIN = 60_000;

test('the demo shows every state', async () => {
  const state = await demoState(START);
  assert.deepEqual([...new Set(state.attempts.map((t) => t.state))].sort(), [...STATES].sort());
  assert.deepEqual([...new Set(state.agents.map((a) => a.state))].sort(), [...STATES].sort());
});

test('the demo is the same each time', async () => {
  assert.deepEqual(await demoState(START), await demoState(START));
});

test('the demo has something for every view', async () => {
  const state = await demoState(START);
  for (const list of ['runs', 'plans', 'tasks', 'needs', 'events']) assert.ok(state[list].length >= 2, list);
  assert.ok(state.runs.some((r) => r.phases.some((p) => p.state === 'active')));
  assert.ok(state.agents.some((a) => state.attempts.filter((t) => t.agentId === a.id).length > 1));
  assert.ok(state.interruptions.some((i) => i.attemptIds.length >= 2 && i.causes.length === 1));
  assert.ok(state.interruptions.some((i) => i.causes.length === 0));
  assert.ok(state.tasks.some((t) => t.doneIn.length && t.openIn.length));
  assert.ok(state.attempts.every((t) => t.asked));
});

test('one demo source fails and one counts unreadable lines', async () => {
  const state = await demoState(START);
  assert.equal(state.sources.filter((s) => s.status === 'error').length, 1);
  assert.ok(state.sources.some((s) => s.status === 'ok' && s.skipped > 0));
});

test('as time passes the demo stays alive and its past does not move', async () => {
  const [one, two] = [await demoState(START), await demoState(START, START + 5 * MIN)];
  const running = (s) => s.attempts.filter((t) => t.state === 'running').map((t) => t.id);
  assert.deepEqual(running(one), running(two));
  assert.deepEqual(one.attempts.map((t) => t.startedAt), two.attempts.map((t) => t.startedAt));
});

test('the demo adapters follow the contract', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'runline-demo-'));
  try {
    for (const adapter of demoAdapters(START)) {
      const report = await checkAdapter(adapter, { root: folder, emptyRoot: folder, home: folder });
      // The demo is there whatever the folder, and one source fails on purpose.
      const failed = report.filter((r) => !r.ok).map((r) => r.rule);
      if (adapter.id !== 'demo-notes') assert.deepEqual(failed, ['detect'], adapter.id);
      else assert.ok(failed.includes('read'));
    }
  } finally {
    rmSync(folder, { recursive: true });
  }
});

test('an open entry of a running agent has no end yet', async () => {
  const state = await demoState(START);
  const [agents] = demoAdapters(START);
  const ctx = { root: '/', home: '/', now: () => START };
  const live = state.attempts.find((t) => t.state === 'running');
  const list = await agents.activity(ctx, live.id);
  assert.deepEqual([list.at(-1).ok, list.at(-1).durationMs], [null, null]);
  const ended = await agents.activity(ctx, state.attempts.find((t) => t.state === 'done').id);
  assert.ok(ended.length > 2 && ended.every((e) => e.ok !== null));
});

test('a cut attempt ends on a failed entry', async () => {
  const state = await demoState(START);
  const [agents] = demoAdapters(START);
  const list = await agents.activity({ now: () => START }, state.attempts.find((t) => t.reason === 'stopped').id);
  assert.equal(list.at(-1).ok, false);
});
