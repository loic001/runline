import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pstackAdapter } from '../src/adapters/pstack.js';
import { merge } from '../src/core/index.js';
import { testAdapter } from '../src/testing.js';
import { NOW, workplace } from './places.js';

const { copy, ctx, top, emptyRoot, home } = workplace(test);
const root = copy('pstack/good', 'good');
const broken = copy('pstack/good', 'broken');
writeFileSync(join(broken, 'todo.md'), `- [ ] 1. ${'x'.repeat(3 * 1024 * 1024)}\n`);
writeFileSync(join(top, 'outside.todo.md'), '- [ ] 1. Outside\n');
testAdapter(test, pstackAdapter(), { root, emptyRoot, home, brokenRoot: broken, forbidden: ['sk-ant-api03', 'Outside', root] });

const read = (where = root) => pstackAdapter().read(ctx(where));
const planOf = async (title, where) => {
  const { plans, tasks } = await read(where);
  const plan = plans.find((p) => p.title === title);
  return { plan, tasks: tasks.filter((t) => t.planId === plan?.id) };
};

test('a todo.md and each .audit/*.todo.md is one plan, titled by its heading or its file', async () => {
  const { plans } = await read();
  assert.deepEqual(plans.map((p) => p.title).sort(), ['Harbour guide', 'Lamp']);
  const bare = copy('pstack/good', 'bare');
  writeFileSync(join(bare, '.audit/no-heading.todo.md'), '- [ ] One\n');
  assert.ok((await read(bare)).plans.some((p) => p.title === 'no-heading'));
});

test('a ticked step is done, and so is a step settled with skip:', async () => {
  const { tasks } = await planOf('Harbour guide');
  assert.deepEqual(tasks.map((t) => t.done), [true, true, false, true, false]);
});

test('a file with no checklist step is no plan, and says nothing of skipped', async () => {
  const empty = copy('pstack/good', 'nochecklist');
  writeFileSync(join(empty, 'todo.md'), '# Notes\nbuy milk\n');
  writeFileSync(join(empty, '.audit/lamp.todo.md'), '# Notes\n');
  const { plans, source } = await read(empty);
  assert.deepEqual(plans, []);
  assert.equal(source.skipped, 0);
});

test('a secret in a step is not shown', async () => {
  const { tasks } = await planOf('Lamp');
  assert.ok(!JSON.stringify(tasks).includes('sk-ant-api03'));
});

test('a file that cannot be read is counted, the others are still read', async () => {
  const { source, plans } = await read(broken);
  assert.equal(source.skipped, 1);
  assert.deepEqual(plans.map((p) => p.title), ['Lamp']);
});

test('a link to a file outside the folder is not followed', async () => {
  const other = copy('pstack/good', 'linked');
  symlinkSync(join(top, 'outside.todo.md'), join(other, '.audit/out.todo.md'));
  const { tasks } = await read(other);
  assert.ok(!tasks.some((t) => t.title.includes('Outside')));
});

test('the same plan in two worktrees is one plan', async () => {
  const state = merge([await read(root)], { now: NOW });
  assert.equal(state.plans.filter((p) => p.title === 'Lamp').length, 1);
  assert.deepEqual(state.plans.find((p) => p.title === 'Lamp').total, 3);
});

test('detect is false for an audit folder with no todo file', async () => {
  const other = copy('pstack/good', 'only-log');
  mkdirSync(join(other, '.audit'), { recursive: true });
  for (const f of ['todo.md', '.audit/lamp.todo.md']) writeFileSync(join(other, f), '');
  assert.equal(await pstackAdapter().detect(ctx(other)), false);
});
