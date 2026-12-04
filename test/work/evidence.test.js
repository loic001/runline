// Evidence (runline-runners, part Q, tasks 5.1 to 5.3): one record per test and check command the
// runner or the merger ran, carried as `Tested:` trailers on the merge commit, read back by the
// rebuild, and shown in status.json, the report and the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRunner } from '../../src/work/attempt.js';
import { TAIL_BYTES, TAIL_LINES, evidenceOf, readTrailers, trailersOf } from '../../src/work/core/evidence.js';
import { clock } from '../../src/work/clock.js';
import { openState, rebuild } from '../../src/work/state.js';
import { ORDERS } from './fakes/messages.js';
import { fakeRepo, tasksMd } from './fakes/repo.js';

const temp = (name) => mkdtempSync(join(tmpdir(), `runline-${name}-`));
const SHA = (c) => c.repeat(40);

test('5.1: a record keeps the command, its code, its time, the commit and tree it ran on, and its last 20 lines, 2 KB at most', () => {
  const output = `${Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join('\n')}\n`;
  const got = evidenceOf({ command: 'npm test -w db', code: 0, ms: 41_000, head: SHA('a'), tree: SHA('b'), output });
  assert.deepEqual(got, { command: 'npm test -w db', code: 0, ms: 41_000, head: SHA('a'), tree: SHA('b'), tail: Array.from({ length: TAIL_LINES }, (_, i) => `line ${i + 11}`).join('\n') });
  const wide = evidenceOf({ command: 'npm run e2e', code: 1, ms: 5, head: SHA('a'), tree: null, output: `${'é'.repeat(3000)}\nlast` });
  assert.ok(Buffer.byteLength(wide.tail) <= TAIL_BYTES, 'cut to 2 KB');
  assert.match(wide.tail, /é\nlast$/, 'the end is kept, never half a character');
  assert.doesNotMatch(wide.tail, /�/);
  assert.equal(evidenceOf({ command: 'true', code: 0, ms: 0, head: SHA('a'), tree: null, output: '' }).tail, '');
});

const ended = async (runner, id, ms = 30_000) => {
  const end = Date.now() + ms;
  for (;;) {
    const got = runner.report().find((r) => r.id === id);
    if (got && got.state !== 'running' && !runner.running().includes(id)) return got;
    if (Date.now() > end) throw new Error(`${id} never ended: ${JSON.stringify(got)}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
};

/** An agent that adds a file of 2.2's folder, ticks 2.2 and commits. */
function agent() {
  const file = join(temp('agent'), 'agent.sh');
  writeFileSync(file, [
    'mkdir -p packages/db && echo table > packages/db/table.txt',
    "sed -i.bak 's/^- \\[ \\] 2\\.2 /- [x] 2.2 /' openspec/changes/billing/tasks.md && rm openspec/changes/billing/tasks.md.bak",
    'git add -A && git -c user.name=agent -c user.email=agent@atlas.example -c commit.gpgsign=false commit -q -m 2.2',
    '',
  ].join('\n'));
  return `sh ${file}`;
}

function specOn(repo, more = {}) {
  repo.write({ 'openspec/changes/billing/tasks.md': tasksMd([['2. Store', ['2.1 Make the table', true], ['2.2 Fill the table', false]]]) });
  const from = repo.commit('billing: tasks', repo.integration);
  repo.git('push', '-q', 'origin', repo.integration);
  return { ...ORDERS.run[0], repo: repo.remote, from, command: agent(), timeLimitMs: 60_000, base: null, findings: [], ...more };
}

const run = async (more) => {
  const runner = createRunner({ clock, folder: temp('machine'), env: { PATH: process.env.PATH } });
  const spec = specOn(fakeRepo(), more);
  runner.start(spec);
  return ended(runner, spec.id);
};

test('5.1: a done attempt reports one record per command it ran, in order, each with its code, a duration, its head and tree', async () => {
  const got = await run({
    tests: { full: 'true', folders: { 'packages/db': 'echo "db: 3 passing"' } },
    checks: [{ name: 'e2e', command: 'echo "e2e: ok"; sleep 0.2' }],
  });
  assert.equal(got.state, 'done', JSON.stringify(got));
  assert.deepEqual(got.evidence.map((e) => [e.command, e.code, e.head, e.tail]), [
    ['echo "db: 3 passing"', 0, got.head, 'db: 3 passing'],
    ['echo "e2e: ok"; sleep 0.2', 0, got.head, 'e2e: ok'],
  ]);
  assert.ok(got.evidence[1].ms >= 200, `a duration: ${got.evidence[1].ms}`);
  assert.match(got.evidence[0].tree, /^[0-9a-f]{40}$/, 'the worktree held exactly its commit');
});

test('5.1: a red command is the last record: what did not run has none; its lines are redacted', async () => {
  const secret = `sk-live-${'a1B2c3D4e5F6g7H8i9J0k1L2'}`;
  const got = await run({
    tests: { full: 'true', folders: { 'packages/db': `echo "connecting with ${secret}"; echo "1 failing"; exit 3` } },
    checks: [{ name: 'e2e', command: 'echo never' }],
  });
  assert.deepEqual([got.state, got.reason.kind], ['failed', 'tests-red']);
  assert.equal(got.evidence.length, 1, 'the check after the red tests did not run: no record');
  assert.equal(got.evidence[0].code, 3);
  assert.ok(!got.evidence[0].tail.includes(secret), 'redacted');
  assert.match(got.evidence[0].tail, /\[hidden\]\n1 failing$/);
  const check = await run({ tests: { full: 'true', folders: { 'packages/db': 'true' } }, checks: [{ name: 'e2e', command: 'echo red; exit 1' }, { name: 'lint', command: 'true' }] });
  assert.deepEqual(check.evidence.map((e) => [e.command, e.code]), [['true', 0], ['echo red; exit 1', 1]]);
  const none = await run({ tests: { full: 'true', folders: {} }, command: 'true' });
  assert.deepEqual([none.reason.kind, none.evidence], ['no-commit', undefined], 'nothing ran: no evidence at all');
});

const record = (command, code, ms) => ({ command, code, ms, head: SHA('a'), tree: SHA('b'), tail: 'the lines never go in a trailer' });

test('5.2: one Tested: trailer per record, its command, exit code and time; read back without the lines', () => {
  const records = [record('npm test -w db', 0, 41_000), record('npm test', 0, 192_000), record('npm run e2e', 2, 3_723_400), record('true', 0, 499)];
  const trailers = trailersOf(records);
  assert.deepEqual(trailers, ['Tested: npm test -w db, exit 0, 41s', 'Tested: npm test, exit 0, 3m12s', 'Tested: npm run e2e, exit 2, 1h02m03s', 'Tested: true, exit 0, 0s']);
  const message = `Merge atlas/billing/2.1 (atlas/billing/2.1/a3)\n\n${trailers.join('\n')}\n`;
  assert.deepEqual(readTrailers(message, SHA('c')), [
    { command: 'npm test -w db', code: 0, ms: 41_000, head: SHA('c'), tree: null, tail: '' },
    { command: 'npm test', code: 0, ms: 192_000, head: SHA('c'), tree: null, tail: '' },
    { command: 'npm run e2e', code: 2, ms: 3_723_000, head: SHA('c'), tree: null, tail: '' },
    { command: 'true', code: 0, ms: 0, head: SHA('c'), tree: null, tail: '' },
  ]);
  assert.deepEqual(readTrailers('Merge atlas/billing/2.1 (atlas/billing/2.1/a1)\n', SHA('c')), [], 'a merge from before evidence carries none');
  assert.deepEqual(trailersOf([record('a, exit 0, 1s\nTested: forged, exit 0', 0, 1000)]), ['Tested: a, exit 0, 1s Tested: forged, exit 0, exit 0, 1s'], 'one line each, whatever the command');
  assert.equal(readTrailers(trailersOf([record('a, exit 0, 1s', 1, 2000)])[0], SHA('c'))[0].command, 'a, exit 0, 1s', 'the last ", exit" is the one');
});

test('5.2: a lost state rebuilt from the merge commits gives each merge the evidence of its trailers, without the lines', () => {
  const state = openState(':memory:');
  const message = 'Merge atlas/billing/2.1 (atlas/billing/2.1/a3)\n\nTested: npm test -w db, exit 0, 41s\nTested: npm test, exit 0, 3m12s\n';
  rebuild(state, {
    now: 1_000,
    branches: [],
    merges: [
      { project: 'atlas', item: 'atlas/billing/1.1', attempt: 'atlas/billing/1.1/a1', life: { state: 'merged', at: null, commit: SHA('b') }, message: 'Merge atlas/billing/1.1 (atlas/billing/1.1/a1)\n' },
      { project: 'atlas', item: 'atlas/billing/2.1', attempt: 'atlas/billing/2.1/a3', life: { state: 'merged', at: null, commit: SHA('c') }, message },
    ],
  });
  const [old, merged] = state.list('merges').sort((a, b) => a.life.at - b.life.at);
  assert.deepEqual(old, { project: 'atlas', item: 'atlas/billing/1.1', attempt: 'atlas/billing/1.1/a1', life: { state: 'merged', at: 998, commit: SHA('b') } }, 'a merge from before evidence: as before, no message kept');
  assert.deepEqual(merged.life.evidence, [
    { command: 'npm test -w db', code: 0, ms: 41_000, head: SHA('c'), tree: null, tail: '' },
    { command: 'npm test', code: 0, ms: 192_000, head: SHA('c'), tree: null, tail: '' },
  ]);
  assert.equal('message' in merged, false);
});
