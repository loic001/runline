import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { superpowersAdapter } from '../src/adapters/superpowers.js';
import { merge } from '../src/core/index.js';
import { testAdapter } from '../src/testing.js';
import { NOW, workplace } from './places.js';

const { copy, ctx, top, emptyRoot, home } = workplace(test);
const root = copy('superpowers/good', 'good');
writeFileSync(join(top, 'lost-plan.md'), '### Task 1: Outside\n');
testAdapter(test, superpowersAdapter(), { root, emptyRoot, home, brokenRoot: copy('superpowers/broken', 'broken'), forbidden: ['Outside', root] });

const read = () => superpowersAdapter().read(ctx(root));

test('a task is done by a complete line with no fix round after it', async () => {
  const { tasks, plans } = await read();
  const own = tasks.filter((t) => t.planId === plans.find((p) => p.title === 'lamp-plan').id);
  assert.deepEqual(own.map((t) => [t.title, t.done]), [['Task 1: Light the lamp', true], ['Task 2: Turn the lamp', false], ['Task 3: Dim the lamp', false], ['Task 4: Paint the lamp', false]]);
});

test('a complete line of another form is counted, not believed', async () => {
  assert.equal((await read()).source.skipped, 2, 'the odd line, and the plan that cannot be read');
});

test('a plan outside of the folder is not opened and cannot be all done', async () => {
  const state = merge([await read()], { now: NOW });
  const lost = state.plans.find((p) => p.title === 'lost-plan');
  assert.deepEqual([lost.done, lost.total], [1, 2]);
});

test('a link to a plan outside is not followed', async () => {
  const other = copy('superpowers/good', 'linked');
  symlinkSync(join(top, 'lost-plan.md'), join(other, 'docs/link.md'));
  writeFileSync(join(other, '.superpowers/sdd/lost-plan/progress.md'), '# SDD ledger — plan: docs/link.md\nTask 1: complete (x)\n');
  const { tasks } = await superpowersAdapter().read(ctx(other));
  assert.ok(!tasks.some((t) => t.title.includes('Outside')));
});

test('a plan written as a checklist, and a done task the plan does not have', async () => {
  const other = copy('superpowers/good', 'list');
  writeFileSync(join(other, 'docs/lamp-plan.md'), '- [ ] 1.1 Light\n- [ ] 1.2 Turn\n');
  writeFileSync(join(other, '.superpowers/sdd/lamp-plan/progress.md'), '# SDD ledger — plan: docs/lamp-plan.md\nTask 1.1: complete (x)\nTask 9: complete (x)\n');
  const { tasks, plans } = await superpowersAdapter().read(ctx(other));
  const lamp = plans.find((p) => p.title === 'lamp-plan').id;
  assert.deepEqual(tasks.filter((t) => t.planId === lamp).map((t) => [t.title, t.done]), [['1.1 Light', true], ['1.2 Turn', false], ['Task 9', true]]);
});
