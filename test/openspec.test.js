import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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
