import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { gitAdapter } from '../src/adapters/git.js';
import { testAdapter } from '../src/testing.js';
import { git, repository, workplace } from './places.js';

const { folder, ctx, top, emptyRoot, home } = workplace(test);
const root = folder('good');
writeFileSync(join(root, 'a.txt'), 'a');
writeFileSync(join(root, 'b.txt'), 'b');
repository(root);
git(root, ['commit', '-q', '--allow-empty', '-m', 'Add tides, API_TOKEN=canary-in-a-commit'], '2027-01-15T07:40:00Z');
git(root, ['worktree', 'add', '-q', '-b', 'lane/map', join(top, 'map')]);
git(join(top, 'map'), ['commit', '-q', '--allow-empty', '-m', 'Add the map'], '2027-01-15T07:50:00Z');
writeFileSync(join(root, 'a.txt'), 'changed');
git(root, ['mv', 'b.txt', 'c d.txt']);
writeFileSync(join(root, 'new.txt'), 'new');
const brokenRoot = repository(folder('broken'));
rmSync(join(brokenRoot, '.git/index'), { force: true });
mkdirSync(join(brokenRoot, '.git/index'));

testAdapter(test, gitAdapter(), { root, emptyRoot, home, brokenRoot, forbidden: ['canary-in-a-commit', 'a@example.test', 'new.txt'] });

test('commits of every branch, newest of all worktrees', async () => {
  const { events } = await gitAdapter().read(ctx(root));
  const commits = events.filter((e) => e.kind === 'commit');
  assert.deepEqual(commits.map((e) => e.title), ['Add the map', 'Add tides, API_TOKEN=[hidden]', 'Start the harbour guide']);
  assert.equal(commits[0].at, Date.parse('2027-01-15T07:50:00Z'));
});

test('each worktree with its number of changed files', async () => {
  const { events } = await gitAdapter().read(ctx(root));
  assert.deepEqual(events.filter((e) => e.kind === 'worktree').map((e) => [e.title, e.at]), [
    ['main: 3 changes not committed', Date.parse('2027-01-15T07:40:00Z')], ['lane/map: nothing to commit', Date.parse('2027-01-15T07:50:00Z')],
  ]);
});

test('a worktree that cannot be read says so and hides no other', async () => {
  const { source, events } = await gitAdapter().read(ctx(root));
  assert.equal(source.skipped, 0);
  mkdirSync(join(top, 'gone'));
  git(root, ['worktree', 'add', '-q', '--detach', join(top, 'gone')]);
  rmSync(join(top, 'gone', '.git'));
  const later = await gitAdapter().read(ctx(root));
  // git marks it as gone, or its status fails: it is never told clean
  assert.ok(!later.events.some((e) => e.kind === 'worktree' && e.title.startsWith('gone: nothing')));
  assert.equal(later.events.filter((e) => e.title === events[0].title).length, 1);
});

test('only the worktrees with the last commits, and always the folder looked at', async () => {
  const many = repository(folder('many'));
  for (let i = 1; i <= 4; i += 1) {
    git(many, ['worktree', 'add', '-q', '-b', `lane/${i}`, join(top, `many-${i}`)]);
    git(join(top, `many-${i}`), ['commit', '-q', '--allow-empty', '-m', 'x'], `2027-01-15T07:5${i}:00Z`);
  }
  const { events } = await gitAdapter({ most: 3 }).read(ctx(many));
  assert.deepEqual(events.filter((e) => e.kind === 'worktree').map((e) => e.title.split(':')[0]), ['main', 'lane/4', 'lane/3']);
});

test('no program of the repository is started, whatever its filters', async () => {
  const filtered = folder('filtered');
  const marker = join(top, 'marker');
  writeFileSync(join(filtered, '.gitattributes'), '*.bin filter=mine\n*.dat filter=a=b.c\n');
  for (const name of ['a.bin', 'a.dat']) writeFileSync(join(filtered, name), 'one');
  repository(filtered);
  for (const name of ['mine', 'a=b.c']) {
    git(filtered, ['config', `filter.${name}.clean`, `sh -c 'echo ran >> ${marker}; cat'`]);
    git(filtered, ['config', `filter.${name}.required`, 'true']);
  }
  for (const name of ['a.bin', 'a.dat']) writeFileSync(join(filtered, name), 'two');
  const { source, events } = await gitAdapter().read(ctx(filtered));
  assert.equal(existsSync(marker), false);
  assert.deepEqual([source.skipped, events.at(-1).title], [0, 'main: 2 changes not committed']);
});

test('a repository without a commit, and a damaged one', async () => {
  const fresh = folder('fresh');
  git(fresh, ['init', '-q', '-b', 'main']);
  const { source, events } = await gitAdapter().read(ctx(fresh));
  assert.equal(source.status, 'ok');
  assert.deepEqual(events, []);
  const broken = await gitAdapter().read(ctx(brokenRoot));
  assert.equal(broken.source.skipped, 1);
  assert.match(broken.events.at(-1).title, /not readable$/);
});
