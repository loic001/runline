// The attempt runner (part C, src/work/attempt.js) against the Runner interface the machine agent
// (part B) holds. The fake runner and the real one share the first tests; the last ones run the
// real runner with the scripted agent on a real repository (task 4.2, 4.3).
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { contract } from './harness.js';
import { ORDERS } from '../fakes/messages.js';
import { encode, parseReport } from '../../../src/work/core/protocol.js';
import { fakeClock } from '../fakes/clock.js';
import { fakeRunner } from '../fakes/runner.js';
import { fakeRepo, tasksMd } from '../fakes/repo.js';
import { clock } from '../../../src/work/clock.js';

const AGENT = join(import.meta.dirname, '../fakes/agent.mjs');
const folder = () => mkdtempSync(join(tmpdir(), 'runline-machine-'));
const real = (env = {}) => async () => (await import('../../../src/work/attempt.js')).createRunner({ clock, folder: folder(), env: { PATH: process.env.PATH, ...env } });
const IMPLEMENTATIONS = [['fake', () => fakeRunner(fakeClock())], ['real', real({ FAKE_AGENT: JSON.stringify({ sleepMs: 3_000 }) })]];

/** A spec on a fresh repository whose change billing has 2.2 open. */
function specOn(repo, more = {}) {
  repo.write({ 'openspec/changes/billing/tasks.md': tasksMd([['2. Store', ['2.1 Make the table', true], ['2.2 Fill the table', false]]]) });
  const from = repo.commit('billing: tasks', repo.integration);
  repo.git('push', '-q', 'origin', repo.integration);
  return { ...ORDERS.run[0], repo: repo.remote, from, command: `node ${AGENT}`, tests: { full: 'true', folders: {} }, timeLimitMs: 60_000, ...more };
}

const until = async (runner, id, states, ms = 30_000) => {
  const end = Date.now() + ms;
  for (;;) {
    const got = runner.report().find((r) => r.id === id);
    if (got && states.includes(got.state)) return got;
    if (Date.now() > end) throw new Error(`${id} never reached ${states}: ${JSON.stringify(got)}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
};
const readable = (runner) => parseReport(encode({ v: 1, kind: 'report', machine: 'beta', sentAt: 1, metrics: null, attempts: runner.report(), usage: runner.usage(), logs: runner.logs() }), 'beta');

contract('the same attempt started twice runs once, and what it reports fits the protocol', IMPLEMENTATIONS, async (runner) => {
  const spec = specOn(fakeRepo());
  runner.start(spec);
  runner.start(spec);
  assert.deepEqual(runner.running(), [spec.id]);
  const got = readable(runner);
  assert.equal(got.ok, true, got.why);
  assert.equal(got.report.attempts.filter((a) => a.id === spec.id).length, 1);
});

contract('a stopped attempt reports requeued with its why, and is never started again', IMPLEMENTATIONS, async (runner) => {
  const spec = specOn(fakeRepo());
  runner.start(spec);
  runner.stop(spec.id, 'drain');
  const got = await until(runner, spec.id, ['requeued']);
  assert.equal(got.why, 'drain');
  runner.forget({ attempts: [spec.id], usage: 0, logs: [] });
  runner.start(spec);
  assert.deepEqual(runner.running(), []);
});

const REAL = [['real', () => 'real']];

contract('a scripted agent that commits and ticks gives a done attempt, its branch pushed', REAL, async () => {
  const runner = await real({ FAKE_AGENT: JSON.stringify({ commit: true, tick: true }) })();
  const repo = fakeRepo();
  const spec = specOn(repo);
  runner.start(spec);
  const got = await until(runner, spec.id, ['done', 'failed']);
  assert.equal(got.state, 'done', JSON.stringify(got));
  assert.notEqual(got.head, spec.from);
  assert.equal(repo.git('ls-remote', repo.remote, spec.branch).split('\t')[0], got.head);
});

contract('a commit without the tick is a failure, not-ticked', REAL, async () => {
  const runner = await real({ FAKE_AGENT: JSON.stringify({ commit: true, tick: false }) })();
  const spec = specOn(fakeRepo());
  runner.start(spec);
  const got = await until(runner, spec.id, ['done', 'failed']);
  assert.deepEqual([got.state, got.reason?.kind], ['failed', 'not-ticked']);
});

contract('the agent reads nothing on stdin and holds no removed name', REAL, async () => {
  const seen = join(folder(), 'seen.json');
  const runner = await real({ PAYMENT_SECRET_KEY: 'x', CLOUD_TOKEN: 'y', KEPT: 'z', FAKE_AGENT: JSON.stringify({ report: seen, commit: true, tick: true }) })();
  const spec = specOn(fakeRepo(), { removeEnv: ['PAYMENT_*', 'CLOUD_TOKEN'] });
  runner.start(spec);
  await until(runner, spec.id, ['done', 'failed']);
  const { stdin, env } = JSON.parse(readFileSync(seen, 'utf8'));
  assert.ok(stdin === '' || stdin === null);
  assert.deepEqual(Object.keys(env).filter((name) => /^PAYMENT_|^CLOUD_TOKEN$/.test(name)), []);
  assert.equal(env.KEPT, 'z');
  assert.equal(env.RUNLINE_ATTEMPT, spec.id);
});

contract('past its time limit an attempt is stopped and fails, time-limit', REAL, async () => {
  const runner = await real({ FAKE_AGENT: JSON.stringify({ sleepMs: 20_000 }) })();
  const spec = specOn(fakeRepo(), { timeLimitMs: 500 });
  runner.start(spec);
  const got = await until(runner, spec.id, ['done', 'failed'], 10_000);
  assert.deepEqual([got.state, got.reason?.kind], ['failed', 'time-limit']);
});
