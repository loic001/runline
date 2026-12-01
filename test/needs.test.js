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
