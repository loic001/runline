import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { needsAdapter } from '../src/adapters/needs.js';
import { testAdapter } from '../src/testing.js';
import { workplace } from './places.js';

const { copy, ctx, emptyRoot, home } = workplace(test);
const root = copy('needs/good', 'good');
testAdapter(test, needsAdapter(), { root, emptyRoot, home, brokenRoot: copy('needs/broken', 'broken'), forbidden: ['canary-in-a-need'] });

test('open items wait, ticked ones do not', async () => {
  const { needs } = await needsAdapter().read(ctx(root));
  assert.deepEqual(needs.map((n) => [n.title, n.detail]), [['Choose the colour of the lamp', 'Green or white. DB_PASSWORD=[hidden]'], ['Give the name of the pier', null]]);
});

test('the id follows the title, not the line', async () => {
  const ids = async () => (await needsAdapter().read(ctx(root))).needs.map((n) => n.id);
  const before = await ids();
  writeFileSync(join(root, 'runline.needs.md'), '- Other\n- Give the name of the pier\n- Other\n');
  const after = await ids();
  assert.equal(after[1], before[1]);
  assert.equal(new Set(after).size, 3);
});

test('choices are given with the need, cleaned like any text', async () => {
  const place = copy('needs/good', 'choices');
  writeFileSync(join(place, 'runline.needs.md'), '- Lamp\n  Green or white.\n  ? Green | White | KEY=sk_live_aaaaaaaaaaaaaaaaaaaaaaaa\n- Pier\n');
  const { needs } = await needsAdapter().read(ctx(place));
  assert.deepEqual(needs.map((n) => [n.title, n.detail, n.choices, n.rank]), [['Lamp', 'Green or white.', ['Green', 'White', 'KEY=[hidden]'], 0], ['Pier', null, [], 1]]);
  assert.equal(needs[0].answer, null);
});

test('the last answer of runline.answers.md is read back, for the needs that are still there', async () => {
  const place = copy('needs/good', 'answered');
  writeFileSync(join(place, 'runline.needs.md'), '- Lamp\n  ? Green | White\n- Pier\n');
  const [lamp, pier] = (await needsAdapter().read(ctx(place))).needs;
  writeFileSync(join(place, 'runline.answers.md'), [
    '# Answers', '', `## Lamp\n- id: ${lamp.id}\n- question: ${lamp.question}\n- choice: Green\n- at: 2026-12-02T10:00:00.000Z`,
    `## Lamp\n- id: ${lamp.id}\n- question: ${lamp.question}\n- choice: White\n- at: 2026-12-02T10:05:00.000Z`,
    '## Gone\n- id: needs:0000000000000000-1\n- question: 0000000000000000\n- answer: x\n- at: 2026-12-02T10:00:00.000Z', '## Broken\n- id: x', '',
  ].join('\n'));
  const snapshot = await needsAdapter().read(ctx(place));
  assert.deepEqual(snapshot.needs.map((n) => n.answer), [{ text: 'White', at: Date.parse('2026-12-02T10:05:00.000Z') }, null]);
  assert.equal(snapshot.needs[1].id, pier.id);
  assert.equal(snapshot.source.skipped, 1);
});

// An answer belongs to the question it was given to, not to an id that another question may take.
async function answerFirst(place, needs, text) {
  writeFileSync(join(place, 'runline.needs.md'), needs);
  const [first] = (await needsAdapter().read(ctx(place))).needs;
  const { createAnswers } = await import('../src/server/answer.js');
  const got = await createAnswers({ root: place }).take(Buffer.from(JSON.stringify({ id: first.id, question: first.question, choice: text })));
  assert.ok(got.answer, JSON.stringify(got));
  return first;
}

test('removing the first of two items of the same title does not give its answer to the second', async () => {
  const place = copy('needs/good', 'same-title');
  await answerFirst(place, '- Deploy?\n  ? Yes | No\n- Deploy?\n  ? Yes | No\n', 'Yes');
  assert.deepEqual((await needsAdapter().read(ctx(place))).needs.map((n) => n.answer?.text ?? null), ['Yes', null]);
  writeFileSync(join(place, 'runline.needs.md'), '- Deploy?\n  ? Yes | No\n');
  const [left] = (await needsAdapter().read(ctx(place))).needs;
  assert.equal(left.answer, null);
});

test('a new item that reuses the title of an answered one is not answered', async () => {
  const place = copy('needs/good', 'reused-title');
  await answerFirst(place, '- Merge to main?\n  The labels.\n  ? Yes | No\n', 'Yes');
  writeFileSync(join(place, 'runline.needs.md'), '- Merge to main?\n  The scanner.\n  ? Yes | No\n');
  assert.equal((await needsAdapter().read(ctx(place))).needs[0].answer, null);
  writeFileSync(join(place, 'runline.needs.md'), '- Merge to main?\n  ? Yes | No, wait\n');
  assert.equal((await needsAdapter().read(ctx(place))).needs[0].answer, null);
});
