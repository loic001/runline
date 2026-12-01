import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openspecAdapter } from '../src/adapters/openspec.js';
import { merge } from '../src/core/index.js';
import { testAdapter } from '../src/testing.js';
import { git, NOW, repository, workplace } from './places.js';

const { copy, ctx, top, emptyRoot, home } = workplace(test);
const root = repository(copy('openspec/good', 'good'));
const brokenRoot = copy('openspec/broken', 'broken');
const listing = (changes) => async () => JSON.stringify({ changes });
const right = [{ name: 'harbour-map', completedTasks: 2, totalTasks: 2 }, { name: 'tide-tables', completedTasks: 1, totalTasks: 3 }];
const adapter = (list = async () => null) => openspecAdapter({ list });

testAdapter(test, adapter(listing(right)), { root, emptyRoot, home, brokenRoot, forbidden: ['canary-in-a-task'] });

const read = async (a = adapter(), where = root) => a.read(ctx(where));
const plan = (snapshot, id) => merge([snapshot], { now: NOW }).plans.find((p) => p.id === `openspec:${id}`);

test('without the openspec command the files are enough', async () => {
  const snapshot = await read();
  assert.equal(snapshot.source.skipped, 0);
  assert.deepEqual([plan(snapshot, 'tide-tables').done, plan(snapshot, 'tide-tables').total], [1, 3]);
  assert.deepEqual(snapshot.plans.map((p) => p.title), ['harbour-map', 'tide-tables']);
  assert.ok(snapshot.tasks.some((t) => t.id === 'openspec:tide-tables:1.2' && t.title === '1.2 Store seven days for every port' && t.place === 'main'));
});

test('a worktree counts the same tasks once', async () => {
  const other = join(top, 'other');
  git(root, ['worktree', 'add', '-q', '-b', 'lane/other', other]);
  const path = join(other, 'openspec/changes/tide-tables/tasks.md');
  writeFileSync(path, readFileSync(path, 'utf8').replace('[ ] 1.2', '[x] 1.2'));
  mkdirSync(join(other, 'openspec/changes/new-buoy'));
  writeFileSync(join(other, 'openspec/changes/new-buoy/tasks.md'), '- [ ] 1.1 Paint it\n');
  mkdirSync(join(other, 'openspec/changes/old-pier'));
  writeFileSync(join(other, 'openspec/changes/old-pier/tasks.md'), '- [ ] 1.1 Old\n');
  const snapshot = await read();
  const state = merge([snapshot], { now: NOW });
  assert.deepEqual([plan(snapshot, 'tide-tables').done, plan(snapshot, 'tide-tables').total], [2, 3]);
  const task = state.tasks.find((t) => t.id === 'openspec:tide-tables:1.2');
  assert.deepEqual([task.doneIn, task.openIn], [['lane/other'], ['main']]);
  assert.ok(plan(snapshot, 'new-buoy'));
  assert.equal(plan(snapshot, 'old-pier'), undefined, 'archived in the folder looked at');
  git(root, ['worktree', 'remove', '--force', other]);
});

test('when openspec counts otherwise, the plan cannot be all done', async () => {
  for (const [done, total] of [[2, 3], [1, 2]]) {
    const snapshot = await read(adapter(listing([{ name: 'harbour-map', completedTasks: done, totalTasks: total }, right[1]])));
    assert.ok(plan(snapshot, 'harbour-map').done < plan(snapshot, 'harbour-map').total);
    assert.equal(snapshot.source.skipped, 1);
  }
});

test('openspec is asked again only when a file changed', async () => {
  let asked = 0;
  const a = adapter(async () => { asked += 1; return JSON.stringify({ changes: right }); });
  await read(a);
  await read(a);
  assert.equal(asked, 1);
  const path = join(root, 'openspec/changes/harbour-map/tasks.md');
  const before = readFileSync(path);
  writeFileSync(path, `${before}- [ ] 1.9 More\n`);
  await read(a);
  assert.equal(asked, 2);
  writeFileSync(path, before);
});

test('an answer that cannot be read is counted and the files are used', async () => {
  for (const answer of ['not json', '{}', '{"changes":[{"name":5}]}']) {
    const snapshot = await read(adapter(async () => answer));
    assert.equal(snapshot.source.skipped, 1, answer);
    assert.equal(plan(snapshot, 'tide-tables').total, 3);
  }
});

test('a command that fails is an error that is shown', async () => {
  const snapshot = await read(adapter(async () => { throw new Error('no root'); }));
  assert.equal(snapshot.source.skipped, 1);
  assert.equal(plan(snapshot, 'tide-tables').total, 3);
});

/** A worktree of its own for each test. */
async function worktree(name, change, check) {
  const other = join(top, name);
  git(root, ['worktree', 'add', '-q', '-b', `lane/${name}`, other]);
  try {
    await change(join(other, 'openspec/changes'));
    const snapshot = await read();
    check(snapshot, merge([snapshot], { now: NOW }));
  } finally {
    chmodSync(join(other, 'openspec/changes'), 0o755);
    git(root, ['worktree', 'remove', '--force', other]);
  }
}

test('a task renumbered in an old worktree ticks nothing here', () => worktree('renumbered', (at) => {
  writeFileSync(join(at, 'tide-tables/tasks.md'), '- [x] 1.2 Draw the pier\n');
}, (snapshot, state) => {
  const task = state.tasks.find((t) => t.id === 'openspec:tide-tables:1.2');
  assert.deepEqual([task.title, task.done, state.sources[0].skipped], ['1.2 Store seven days for every port', false, 1]);
}));

test('a file that cannot be read hides no other plan, and its own never looks complete', () => worktree('shut', (at) => {
  chmodSync(join(at, 'harbour-map/tasks.md'), 0);
}, (snapshot) => {
  assert.deepEqual([snapshot.source.status, snapshot.source.skipped], ['ok', 1]);
  assert.deepEqual([plan(snapshot, 'harbour-map').done, plan(snapshot, 'harbour-map').total, plan(snapshot, 'tide-tables').total], [2, 3, 3]);
  assert.ok(snapshot.tasks.some((t) => t.title === 'Its tasks cannot be read' && t.place === 'lane/shut'));
}));

test('a file that is too large is the same', () => worktree('large', (at) => {
  writeFileSync(join(at, 'harbour-map/tasks.md'), `- [x] 1.1 a\n${'x'.repeat(2.1 * 1024 * 1024)}`);
}, (snapshot) => assert.deepEqual([snapshot.source.skipped, plan(snapshot, 'harbour-map').total], [1, 3])));

test('a worktree whose changes cannot be read is counted, and no plan looks complete', () => worktree('closed', (at) => {
  chmodSync(at, 0);
}, (snapshot) => {
  assert.equal(snapshot.source.skipped, 1);
  for (const p of merge([snapshot], { now: NOW }).plans) assert.ok(p.done < p.total, p.title);
}));
