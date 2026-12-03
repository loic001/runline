import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { demoAdapters, demoMachinesState, demoProjectAdapters, demoState, demoWork } from '../src/demo/index.js';
import { readSource } from '../src/adapter.js';
import { STATES, merge, readSnapshot } from '../src/core/index.js';
import { checkAdapter } from '../src/testing.js';
import { STATUS_STALE_MS } from '../src/work/core/types.js';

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

const ctx = { root: '/', home: '/', now: () => START };

test('the demo has a fleet of its own: alpha, beta and laptop, and the work of project harbour on them', async () => {
  const state = await demoMachinesState(START);
  assert.deepEqual(state.machines.map((m) => [m.name, m.look]), [['alpha', 'busy'], ['beta', 'ok'], ['laptop', 'unreachable']]);
  const snapshot = await readSource(demoWork(START), ctx);
  assert.deepEqual(readSnapshot(snapshot).problems, []);
  const { work } = snapshot;
  assert.equal(work.answering, true);
  assert.ok(START - work.at < STATUS_STALE_MS, 'the demo coordinator answers');
  assert.deepEqual(work.machines.map((m) => [m.name, m.slots]), [['alpha', 3], ['beta', 2], ['laptop', 0]]);
  assert.ok(work.machines.some((m) => m.pace.kind === 'half'), 'an account on half pace, for "limited by usage"');
  assert.ok(work.machines.some((m) => m.drained?.by === 'maya'), 'a machine drained by a person');
  assert.ok(work.machines.every((m) => m.leases.every((l) => work.items.some((i) => i.attempt === l.attempt))));
  assert.ok(work.items.every((i) => i.id.startsWith('harbour/')));
  assert.ok(work.merged.some((m) => m.live), 'a merge that is live in a stage');
  assert.ok(new Set(work.items.map((i) => i.state)).size >= 4, 'items in several states');
  // Its agents link to the demo's plans, and are among the others.
  const joined = merge([...(await Promise.all(demoAdapters(START).map((a) => readSource(a, ctx)))), snapshot], { now: START });
  const own = joined.agents.filter((a) => a.id.startsWith('demo-work:'));
  assert.ok(own.length >= 2 && own.every((a) => joined.tasks.some((t) => t.id === a.taskId)), 'each links to a task of the demo');
  assert.deepEqual([...new Set(own.map((a) => a.machine))].sort(), ['alpha', 'beta']);
});

test('the demo work follows the contract of an adapter', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'runline-demo-work-'));
  try {
    const report = await checkAdapter(demoWork(START), { root: folder, emptyRoot: folder, home: folder });
    assert.deepEqual(report.filter((r) => !r.ok).map((r) => r.rule), ['detect'], 'it is there whatever the folder');
  } finally {
    rmSync(folder, { recursive: true });
  }
});

test('the demo is the same each time, with its work', async () => {
  assert.deepEqual(await readSource(demoWork(START), ctx), await readSource(demoWork(START), ctx));
  assert.ok(demoProjectAdapters(START).some((a) => a.id === 'demo-work'), 'runline --demo reads it');
});

test('no real name is in the demo: not in its files, not in what it says', async () => {
  const REAL = /forge|lo[iï]c|lolo|delobel|\w@[\w-]+\.[a-z]{2,}/i;
  const folder = join(import.meta.dirname, '../src/demo');
  for (const name of readdirSync(folder)) assert.doesNotMatch(readFileSync(join(folder, name), 'utf8'), REAL, name);
  const said = JSON.stringify([await demoMachinesState(START), await readSource(demoWork(START), ctx)]);
  assert.doesNotMatch(said, REAL);
});
