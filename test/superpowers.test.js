import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, writeFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { superpowersAdapter } from '../src/adapters/superpowers.js';
import { merge } from '../src/core/index.js';
import { testAdapter } from '../src/testing.js';
import { git, NOW, repository, workplace } from './places.js';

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
  assert.equal((await read()).source.skipped, 3, 'the two odd lines, and the plan that cannot be read');
});

test('a plan outside of the folder is not opened and cannot be all done', async () => {
  const state = merge([await read()], { now: NOW });
  const lost = state.plans.find((p) => p.title === 'lost-plan');
  assert.deepEqual([lost.done, lost.total], [1, 2]);
});

test('a link to a plan outside is not followed', async () => {
  const other = copy('superpowers/good', 'linked');
  symlinkSync(join(top, 'lost-plan.md'), join(other, 'docs/link.md'));
  writeFileSync(join(other, '.superpowers/sdd/lost-plan/progress.md'), '# SDD ledger — plan: docs/link.md\nTask 1: complete (commits aaaaaaa..bbbbbbb, review clean)\n');
  const { tasks } = await superpowersAdapter().read(ctx(other));
  assert.ok(!tasks.some((t) => t.title.includes('Outside')));
});

test('a plan written as a checklist, and a done task the plan does not have', async () => {
  const other = copy('superpowers/good', 'list');
  writeFileSync(join(other, 'docs/lamp-plan.md'), '- [ ] 1.1 Light\n- [ ] 1.2 Turn\n');
  writeFileSync(join(other, '.superpowers/sdd/lamp-plan/progress.md'), '# SDD ledger — plan: docs/lamp-plan.md\nTask 1.1: complete (commits aaaaaaa..bbbbbbb, review clean)\nTask 9: complete (commits aaaaaaa..bbbbbbb, review clean)\n');
  const { tasks, plans } = await superpowersAdapter().read(ctx(other));
  const lamp = plans.find((p) => p.title === 'lamp-plan').id;
  assert.deepEqual(tasks.filter((t) => t.planId === lamp).map((t) => [t.title, t.done]), [['1.1 Light', true], ['1.2 Turn', false], ['Task 9', true]]);
});

const CLEAN = 'complete (commits aaaaaaa..bbbbbbb, review clean)';
async function ledger(name, ...said) {
  const other = copy('superpowers/good', name);
  writeFileSync(join(other, '.superpowers/sdd/lamp-plan/progress.md'), ['# SDD ledger — plan: docs/lamp-plan.md', ...said.map((s) => `Task 1: ${s}`), ''].join('\n'));
  writeFileSync(join(other, '.superpowers/sdd/lost-plan/progress.md'), '# SDD ledger — plan: docs/lamp-plan.md\n');
  const { tasks, source } = await superpowersAdapter().read(ctx(other));
  return [tasks.find((t) => t.title.startsWith('Task 1')).done, source.skipped];
}

test('any later line about a task opens it again, and is counted when its form is not known', async () => {
  for (const [i, said] of ['reopened, tests fail', 'BLOCKED: x', 'in progress', 'not complete after all', 'review found 2 issues', 'Complete'].entries()) {
    assert.deepEqual(await ledger(`later-${i}`, CLEAN, said), [false, 1], said);
  }
  assert.deepEqual(await ledger('fix', CLEAN, 'fix round 1/5 (0 addressed, 1 open)'), [false, 0]);
  assert.deepEqual(await ledger('again', CLEAN, 'in progress', CLEAN), [true, 1]);
});

test('only the two known complete lines are believed', async () => {
  for (const [i, said] of ['complete', 'complete (x)', 'complete (', 'complete (with 3 failing tests, not reviewed)', 'complete (commits aaaaaaa..bbbbbbb, review not clean)', 'complete (commits aaaaaaa..bbbbbbb, tests: npm test)', 'complete (commits aaaaaaa..bbbbbbb, review clean) except the paint', `${CLEAN.slice(0, -1)}`].entries()) {
    assert.deepEqual(await ledger(`form-${i}`, said), [false, 1], said);
  }
  assert.deepEqual(await ledger('clean', CLEAN), [true, 0]);
  assert.deepEqual(await ledger('parked', 'complete (commits aaaaaaa..bbbbbbb, 2 parked)'), [true, 0]);
});

test('notes of the ledger about a complete task leave it complete', async () => {
  assert.deepEqual(await ledger('notes', CLEAN, 'minor (deferred): a name is long', 'Ruling: the lamp is green — as asked', 'parked — a name — Ruling: it stands'), [true, 0]);
});

test('a list item is a line of the ledger too', async () => {
  const other = copy('superpowers/good', 'bullets');
  writeFileSync(join(other, '.superpowers/sdd/lamp-plan/progress.md'), `# SDD ledger — plan: docs/lamp-plan.md\nTask 1: ${CLEAN}\n- Task 1: reopened\n`);
  const { tasks } = await superpowersAdapter().read(ctx(other));
  assert.equal(tasks.find((t) => t.title.startsWith('Task 1: Light')).done, false);
});

async function twoPlaces(name, change) {
  const main = repository(copy('superpowers/good', name));
  const other = join(top, `${name}-other`);
  git(main, ['worktree', 'add', '-q', '-b', `lane/${name}`, other]);
  await change(main, other);
  const snapshot = await superpowersAdapter().read(ctx(main));
  return { snapshot, state: merge([snapshot], { now: NOW }) };
}
const lamp = (place, plan, ledger) => {
  writeFileSync(join(place, 'docs/lamp-plan.md'), plan);
  writeFileSync(join(place, '.superpowers/sdd/lamp-plan/progress.md'), `# SDD ledger — plan: docs/lamp-plan.md\n${ledger}`);
};

test('a task of another plan of the same name ticks nothing here', async () => {
  const { state } = await twoPlaces('rewritten', (main, other) => {
    lamp(main, '## Task 1: Check the lamps\n', '');
    lamp(other, '## Task 1: Old pier\n', `Task 1: ${CLEAN}\n`);
  });
  assert.equal(state.tasks.find((t) => t.title === 'Task 1: Check the lamps').done, false);
  assert.equal(state.sources[0].skipped >= 1, true);
});

test('the same task title in a plan of another title ticks nothing here', async () => {
  const { state } = await twoPlaces('retitled', (main, other) => {
    lamp(main, '# Lamps\n## Task 1: Tests\n', '');
    lamp(other, '# Pier\n## Task 1: Tests\n', `Task 1: ${CLEAN}\n`);
  });
  assert.deepEqual(state.tasks.filter((t) => t.title === 'Task 1: Tests').map((t) => t.done).sort(), [false, true]);
  assert.equal(new Set(state.tasks.filter((t) => t.title === 'Task 1: Tests').map((t) => t.planId)).size, 2);
});

test('a ledger that cannot be read hides no other, and its plan never looks complete', async () => {
  const { snapshot, state } = await twoPlaces('shut', (main, other) => {
    lamp(main, '# Lamps\n## Task 1: Tests\n', `Task 1: ${CLEAN}\n`);
    chmodSync(join(main, '.superpowers/sdd/lost-plan/progress.md'), 0);
  });
  assert.equal(snapshot.source.status, 'ok');
  const of = (title) => state.plans.filter((p) => p.title === title).map((p) => [p.done, p.total]);
  assert.deepEqual(of('lamp-plan').find(([, total]) => total === 1), [1, 1]);
  assert.ok(of('lost-plan').some(([done, total]) => done === 0 && total === 1));
});
