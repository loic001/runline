import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LAUNCHER, currentOf, install, layout, versionsIn } from '../src/update/install.js';
import { currentRevision } from '../src/update/check.js';
import { workplace } from './places.js';
import { branch, short } from './update-places.js';

const PACKAGE = JSON.parse(readFileSync(join(import.meta.dirname, '../package.json'), 'utf8'));
const runlineVersion = (home) => execFileSync(process.execPath, [join(home, '.runline/current/bin/runline.js'), '--version'], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: home, RUNLINE_UPDATE_CHECK: 'off' } }).trim();
const note = (home) => readFileSync(join(home, '.runline/current/NOTE'), 'utf8').trim();
const tree = (dir, at = '') => readdirSync(join(dir, at), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? tree(dir, join(at, e.name)) : [join(at, e.name)])).sort();

test('the head of main is installed as the document says: a copy with REVISION, without .git, proved, and current points to it', async (t) => {
  const { top, home } = workplace(t);
  const { source, commits } = branch(top, 2);
  const head = commits[1];
  const done = await install({ home, source });
  const { versions, current, launcher } = layout(home);
  assert.deepEqual([done.revision, done.name, done.dir, done.fetched, done.previous, done.removed], [head, short(head), join(versions, short(head)), true, null, []]);
  assert.deepEqual(readdirSync(versions), [short(head)]);
  assert.equal(readFileSync(join(versions, short(head), 'REVISION'), 'utf8'), `${head}\n`);
  assert.equal(currentRevision(join(versions, short(head))), head);
  assert.equal(existsSync(join(versions, short(head), '.git')), false);
  assert.equal(readlinkSync(current), `versions/${short(head)}`);
  assert.deepEqual([currentOf(home), note(home), runlineVersion(home)], [short(head), 'commit 1', PACKAGE.version]);
  assert.equal(readFileSync(launcher, 'utf8'), LAUNCHER);
  assert.equal(LAUNCHER, '#!/bin/sh\nexec node "$HOME/.runline/current/bin/runline.js" "$@"\n');
  assert.ok(statSync(launcher).mode & 0o100, 'the launcher can be run');
  assert.deepEqual(readdirSync(join(home, '.runline')).sort(), ['bin', 'current', 'versions']);
});

test('the launcher starts the installed copy', async (t) => {
  const { top, home } = workplace(t);
  const { source } = branch(top);
  await install({ home, source });
  const out = execFileSync(join(home, '.runline/bin/runline'), ['--version'], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: home, RUNLINE_UPDATE_CHECK: 'off' } });
  assert.equal(out.trim(), PACKAGE.version);
});

test('running twice ends in the same place, and a commit in place is not fetched again', async (t) => {
  const { top, home } = workplace(t);
  const { source, commits } = branch(top, 2);
  await install({ home, source, revision: commits[1] });
  const before = tree(join(home, '.runline'));
  const never = async () => { throw new Error('git must not run'); };
  const again = await install({ home, source: join(top, 'gone.git'), revision: commits[1], git: never });
  assert.deepEqual([again.fetched, again.previous, again.removed, tree(join(home, '.runline'))], [false, short(commits[1]), [], before]);
  const head = await install({ home, source });
  assert.deepEqual([head.revision, head.fetched, tree(join(home, '.runline'))], [commits[1], false, before]);
});

test('main moves: the new head is installed, and the two last installs are kept', async (t) => {
  const { top, home } = workplace(t);
  const main = branch(top);
  const { versions } = layout(home);
  await install({ home, source: main.source });
  const second = main.commit();
  const two = await install({ home, source: main.source });
  assert.deepEqual([two.revision, two.previous, readdirSync(versions).sort()], [second, short(main.commits[0]), [short(main.commits[0]), short(second)].sort()]);
  const third = main.commit();
  const three = await install({ home, source: main.source });
  assert.deepEqual([three.revision, three.removed, readdirSync(versions).sort()], [third, [short(main.commits[0])], [short(second), short(third)].sort()]);
  assert.equal(note(home), 'commit 2');
});

test('the way back: an older commit asked by its id is installed, and the one it came from is kept', async (t) => {
  const { top, home } = workplace(t);
  const { source, commits } = branch(top, 3);
  const { versions } = layout(home);
  for (const revision of commits.slice(1)) await install({ home, source, revision });
  const back = await install({ home, source, revision: commits[0] });
  assert.deepEqual([back.revision, back.previous, back.removed], [commits[0], short(commits[2]), [short(commits[1])]]);
  assert.deepEqual([readdirSync(versions).sort(), note(home)], [[short(commits[0]), short(commits[2])].sort(), 'commit 0']);
});

test('a commit that does not prove itself changes nothing and leaves no .part', async (t) => {
  const { top, home } = workplace(t);
  const main = branch(top);
  await install({ home, source: main.source });
  const before = tree(join(home, '.runline'));
  const bad = main.commit({ broken: true });
  await assert.rejects(install({ home, source: main.source }), new RegExp(`${short(bad)} does not run$`));
  await assert.rejects(install({ home, source: main.source, revision: bad }), /does not run/);
  assert.deepEqual(tree(join(home, '.runline')), before);
  assert.equal(readlinkSync(layout(home).current), `versions/${short(main.commits[0])}`);
});

test('a commit that is not on the source, or a source that cannot be reached, fails cleanly', async (t) => {
  const { top, home } = workplace(t);
  const { source } = branch(top);
  await assert.rejects(install({ home, source, revision: 'a'.repeat(40) }), /could not fetch aaaaaaaaaaaa/);
  await assert.rejects(install({ home, source: join(top, 'nowhere.git') }), /could not fetch stable from/);
  assert.equal(existsSync(layout(home).current), false);
  assert.deepEqual(readdirSync(layout(home).versions), []);
});

test('only a full commit id is installed, before anything is touched', async (t) => {
  const { home } = workplace(t);
  for (const bad of ['abc123', '0.2.0', 'main', 'A'.repeat(40), `${'a'.repeat(40)} `, `${'a'.repeat(39)}g`, '--upload-pack=x', '']) {
    await assert.rejects(install({ home, source: '/s.git', revision: bad, git: async () => assert.fail('git ran') }), /is not a commit/, bad);
  }
  assert.equal(existsSync(join(home, '.runline')), false);
});

test('what an earlier crash left (.part, current.part) is cleaned, and folders of an older runline (0.1.0) go after a switch', async (t) => {
  const { top, home } = workplace(t);
  const { source, commits } = branch(top);
  const { versions, root } = layout(home);
  mkdirSync(join(versions, '123.part'), { recursive: true });
  writeFileSync(join(versions, '123.part/junk'), 'x');
  mkdirSync(join(versions, '0.1.0'), { recursive: true });
  writeFileSync(join(root, 'current.part'), 'x');
  const done = await install({ home, source });
  assert.deepEqual([readdirSync(versions), done.removed], [[short(commits[0])], ['0.1.0']]);
  assert.equal(lstatSync(join(root, 'current')).isSymbolicLink(), true);
  assert.equal(existsSync(join(root, 'current.part')), false);
});

test('the installs in place are the folders of 12 hex digits, newest first', async (t) => {
  const { home } = workplace(t);
  const { versions } = layout(home);
  const names = ['aaaaaaaaaaaa', 'bbbbbbbbbbbb', 'cccccccccccc'];
  for (const name of [...names, '0.2.0', 'dddddddddddd.part', '123.part', 'notes', 'ABCDEFABCDEF']) mkdirSync(join(versions, name), { recursive: true });
  names.forEach((name, i) => utimesSync(join(versions, name), 1000 + i, 1000 + i));
  assert.deepEqual(versionsIn(versions), ['cccccccccccc', 'bbbbbbbbbbbb', 'aaaaaaaaaaaa']);
});
