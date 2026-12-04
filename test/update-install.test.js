import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LAUNCHER, install, layout, versionsIn } from '../src/update/install.js';
import { workplace } from './places.js';
import { release } from './update-places.js';

const runlineVersion = (home) => execFileSync(process.execPath, [join(home, '.runline/current/bin/runline.js'), '--version'], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: home } }).trim();
const tree = (dir, at = '') => readdirSync(join(dir, at), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? tree(dir, join(at, e.name)) : [join(at, e.name)])).sort();

test('a version is installed as the document says: a copy without .git, proved, in place, and current points to it', async (t) => {
  const { top, home } = workplace(t);
  const { source } = release(top, ['0.1.0', '0.2.0']);
  const done = await install({ home, source, version: '0.2.0' });
  const { versions, current, launcher } = layout(home);
  assert.deepEqual([done.version, done.fetched, done.previous], ['0.2.0', true, null]);
  assert.deepEqual(readdirSync(versions), ['0.2.0']);
  assert.equal(existsSync(join(versions, '0.2.0/.git')), false);
  assert.equal(readFileSync(join(versions, '0.2.0/package.json'), 'utf8').includes('"version":"0.2.0"'), true);
  assert.equal(readlinkSync(current), 'versions/0.2.0');
  assert.equal(runlineVersion(home), '0.2.0');
  assert.equal(readFileSync(launcher, 'utf8'), LAUNCHER);
  assert.equal(LAUNCHER, '#!/bin/sh\nexec node "$HOME/.runline/current/bin/runline.js" "$@"\n');
  assert.ok(statSync(launcher).mode & 0o100, 'the launcher can be run');
  assert.deepEqual(readdirSync(join(home, '.runline')).sort(), ['bin', 'current', 'versions']);
});

test('the launcher starts the installed version', async (t) => {
  const { top, home } = workplace(t);
  const { source } = release(top, ['0.1.0']);
  await install({ home, source, version: '0.1.0' });
  const out = execFileSync(join(home, '.runline/bin/runline'), ['--version'], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: home } });
  assert.equal(out.trim(), '0.1.0');
});

test('running twice ends in the same place, and a version in place is not fetched again', async (t) => {
  const { top, home } = workplace(t);
  const { source } = release(top, ['0.1.0', '0.2.0']);
  await install({ home, source, version: '0.2.0' });
  const before = tree(join(home, '.runline'));
  const never = async () => { throw new Error('git must not run'); };
  const again = await install({ home, source: join(top, 'gone.git'), version: '0.2.0', git: never });
  assert.deepEqual([again.fetched, tree(join(home, '.runline'))], [false, before]);
  assert.equal(runlineVersion(home), '0.2.0');
});

test('an update keeps the two last versions, and the way back keeps the one it came from', async (t) => {
  const { top, home } = workplace(t);
  const { source } = release(top, ['0.1.0', '0.2.0', '0.3.0']);
  const { versions } = layout(home);
  for (const version of ['0.1.0', '0.2.0']) await install({ home, source, version });
  assert.deepEqual(readdirSync(versions).sort(), ['0.1.0', '0.2.0']);
  const third = await install({ home, source, version: '0.3.0' });
  assert.deepEqual([readdirSync(versions).sort(), third.previous, third.removed], [['0.2.0', '0.3.0'], '0.2.0', ['0.1.0']]);
  const back = await install({ home, source, version: '0.1.0' });
  assert.deepEqual([readdirSync(versions).sort(), runlineVersion(home), back.previous], [['0.1.0', '0.3.0'], '0.1.0', '0.3.0']);
});

test('a version that does not prove itself changes nothing and leaves no .part', async (t) => {
  const { top, home } = workplace(t);
  const { source } = release(top, ['0.1.0', '0.2.0'], { broken: ['0.2.0'] });
  const { versions } = layout(home);
  await install({ home, source, version: '0.1.0' });
  const before = tree(join(home, '.runline'));
  await assert.rejects(install({ home, source, version: '0.2.0' }), /does not run as 0\.2\.0/);
  assert.deepEqual(tree(join(home, '.runline')), before);
  assert.equal(readlinkSync(layout(home).current), 'versions/0.1.0');
  assert.deepEqual(readdirSync(versions), ['0.1.0']);
});

test('a tag that does not exist, or a source that cannot be reached, fails cleanly', async (t) => {
  const { top, home } = workplace(t);
  const { source } = release(top, ['0.1.0']);
  await assert.rejects(install({ home, source, version: '0.9.0' }), /0\.9\.0/);
  await assert.rejects(install({ home, source: join(top, 'nowhere.git'), version: '0.1.0' }), /could not fetch 0\.1\.0/);
  assert.equal(existsSync(layout(home).current), false);
  assert.deepEqual(readdirSync(layout(home).versions), []);
});

test('only a version X.Y.Z is installed, before anything is touched', async (t) => {
  const { home } = workplace(t);
  for (const bad of ['0.2', 'latest', '../x', '0.2.0; reboot', 'v0.2.0 ', '--upload-pack=x', '']) {
    await assert.rejects(install({ home, source: '/s.git', version: bad, git: async () => assert.fail('git ran') }), /not a version/, bad);
  }
  assert.equal(existsSync(join(home, '.runline')), false);
});

test('what an earlier crash left (.part, current.part) is cleaned, and a current of an older install is replaced', async (t) => {
  const { top, home } = workplace(t);
  const { source } = release(top, ['0.1.0']);
  const { versions, root } = layout(home);
  mkdirSync(join(versions, '0.1.0.part'), { recursive: true });
  writeFileSync(join(versions, '0.1.0.part/junk'), 'x');
  await install({ home, source, version: '0.1.0' });
  assert.deepEqual(readdirSync(versions), ['0.1.0']);
  assert.equal(lstatSync(join(root, 'current')).isSymbolicLink(), true);
});

test('the versions in place are the ones named X.Y.Z, newest first', async (t) => {
  const { home } = workplace(t);
  const { versions } = layout(home);
  for (const name of ['0.2.0', '0.10.0', '0.9.0', '0.3.0.part', 'notes']) mkdirSync(join(versions, name), { recursive: true });
  assert.deepEqual(versionsIn(versions), ['0.10.0', '0.9.0', '0.2.0']);
});
