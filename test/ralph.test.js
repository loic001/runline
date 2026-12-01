import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ralphAdapter } from '../src/adapters/ralph.js';
import { merge } from '../src/core/index.js';
import { testAdapter } from '../src/testing.js';
import { git, MINUTE, NOW, repository, workplace } from './places.js';

const { copy, ctx, top, emptyRoot, home } = workplace(test);
const root = copy('ralph/good', 'good');
testAdapter(test, ralphAdapter(), { root, emptyRoot, home, brokenRoot: copy('ralph/broken', 'broken'), forbidden: ['canary-in-a-prompt', 'canary-in-progress'] });

const read = (where = root) => ralphAdapter().read(ctx(where));

test('the state file gives the loop, its start and its iteration', async () => {
  const { attempts: [loop] } = await read();
  assert.equal(loop.startedAt, Date.parse('2027-01-15T07:00:00Z'));
  assert.equal(loop.lastSignAt, NOW - 2 * MINUTE);
  assert.equal(loop.doing, 'Iteration 4 of 30');
  assert.match(loop.asked, /^Moor every boat/);
  assert.equal(merge([await read()], { now: NOW }).attempts[0].state, 'running');
});

test('an old state file is never at work', async () => {
  assert.equal(merge([await read()], { now: NOW + 600 * MINUTE }).attempts[0].state, 'unknown');
});

test('a loop without a limit does not invent one', async () => {
  const other = copy('ralph/good', 'endless');
  const path = join(other, '.claude/ralph-loop.local.md');
  writeFileSync(path, readFileSync(path, 'utf8').replace('max_iterations: 30', 'max_iterations: 0'));
  assert.equal((await read(other)).attempts[0].doing, 'Iteration 4');
});

test('no state file, no loop: the needs stay', async () => {
  const other = copy('ralph/good', 'stopped');
  rmSync(join(other, '.claude'), { recursive: true });
  const { attempts, needs } = await read(other);
  assert.equal(attempts.length, 0);
  assert.equal(needs.length, 1);
});

test('what is blocked waits for a person, once for all worktrees', async () => {
  const other = repository(copy('ralph/good', 'repo'));
  git(other, ['worktree', 'add', '-q', '-b', 'lane/x', join(top, 'x')]);
  const { needs } = await read(other);
  assert.deepEqual(needs.map((n) => [n.title, n.detail]), [['Boat 3', 'Tried three knots.\nNeeds a longer rope.']]);
});

test('the activity is the progress file', async () => {
  const entries = await (async (a) => { const s = await a.read(ctx(root)); return a.activity(ctx(root), s.attempts[0].id); })(ralphAdapter());
  assert.deepEqual(entries.map((e) => e.title), ['boat 1: moored; 3 tests pass.', 'boat 2: moored; 5 tests pass, API_KEY=[hidden]']);
});

test('a state file missing one value is counted and shows no loop', async () => {
  for (const line of ['iteration: 4', 'max_iterations: 30', 'started_at: "2027-01-15T07:00:00Z"']) {
    const other = copy('ralph/good', `without-${line.split(':')[0]}`);
    const path = join(other, '.claude/ralph-loop.local.md');
    writeFileSync(path, readFileSync(path, 'utf8').replace(`${line}\n`, ''));
    const { source, attempts } = await read(other);
    assert.deepEqual([source.skipped, attempts.length], [1, 0], line);
  }
});

test('a file that cannot be read is counted and hides no other place', async () => {
  for (const [i, file] of ['loop/BLOCKED.md', '.claude/ralph-loop.local.md'].entries()) {
    const other = repository(copy('ralph/good', `shut-${i}`));
    git(other, ['worktree', 'add', '-q', '-b', 'lane/x', join(top, `shut-${i}-x`)]);
    chmodSync(join(other, file), 0);
    const { source, needs, attempts } = await read(other);
    assert.deepEqual([source.status, source.skipped, needs.length, attempts.length], ['ok', 1, 1, file.startsWith('loop') ? 2 : 1], file);
  }
});
