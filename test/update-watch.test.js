import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cachePath } from '../src/update/check.js';
import { layout } from '../src/update/install.js';
import { modeOf, noticeLine, watch } from '../src/update/watch.js';
import { workplace } from './places.js';
import { branch, short } from './update-places.js';

const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const head = (id) => async (cwd, args) => {
  assert.equal(args[0], 'ls-remote', 'only the check runs git here');
  return { code: 0, err: '', out: `${id}\trefs/heads/stable\n` };
};
const noInstall = () => assert.fail('nothing must be installed');
// an install as install.js gives it, without git
const fakeInstall = (seen = []) => async (asked) => {
  seen.push(asked);
  return { revision: asked.revision, name: short(asked.revision), dir: `/h/.runline/versions/${short(asked.revision)}`, fetched: true, previous: 'aaaaaaaaaaaa', removed: [] };
};

test('which commands only read, which follow main, which do nothing', () => {
  const modes = (...lists) => lists.map((a) => modeOf(a));
  assert.deepEqual(modes([], ['--no-open'], ['--port', '0'], ['--read-only']), ['refresh', 'refresh', 'refresh', 'refresh']);
  assert.deepEqual(modes(['work', 'coordinator'], ['work', 'local', '--as', 'maya'], ['work', 'machine']), ['refresh', 'refresh', 'refresh']);
  assert.deepEqual(modes(['--json'], ['work', 'check'], ['work', 'init'], ['work', 'ctl', 'status'], ['work', 'report'], ['work', 'plan', 'x']), ['read', 'read', 'read', 'read', 'read', 'read']);
  assert.deepEqual(modes(['--json', '--metrics', '--root', '/x'], ['work', 'sync'], ['work'], ['work', '--help'], ['--help'], ['--version'], ['--demo'], ['update'], ['upgrade', '--check'], ['work', 'coordinator', '--help']), Array(10).fill('none'));
});

test('the notice is one line', () => {
  assert.equal(noticeLine({ current: 'aaaaaaaaaaaa', latest: 'bbbbbbbbbbbb' }), 'runline bbbbbbbbbbbb is on main (this is aaaaaaaaaaaa). runline update');
});

const cached = (home, latest, checkedAt = 1) => {
  mkdirSync(join(home, '.runline'), { recursive: true });
  writeFileSync(cachePath(home), JSON.stringify({ checkedAt, latest }));
};

test('a one-shot command reads the cache and never runs git', (t) => {
  const { home } = workplace(t);
  cached(home, B);
  const w = watch(['--json'], { home, env: {}, current: A, git: () => assert.fail('git ran'), install: noInstall });
  w.begin();
  assert.deepEqual([w.mode, w.notice()], ['read', { current: 'aaaaaaaaaaaa', latest: 'bbbbbbbbbbbb' }]);
});

test('a command that says nothing about versions has no notice, whatever the cache holds', (t) => {
  const { home } = workplace(t);
  cached(home, B);
  for (const args of [['--json', '--metrics'], ['--help'], ['work', 'sync']]) assert.equal(watch(args, { home, env: {}, current: A }).notice(), null, args.join(' '));
  assert.equal(watch(['--json'], { home, env: { RUNLINE_UPDATE_CHECK: 'off' }, current: A }).notice(), null);
});

test('a long-running command checks at the start and again after `every`, and installs nothing while main stays', async (t) => {
  const { home } = workplace(t);
  let asked = 0;
  const git = async (cwd, args) => { asked += 1; return head(A)(cwd, args); };
  const w = watch(['work', 'local'], { home, env: {}, current: A, git, every: 30, install: noInstall });
  w.begin();
  w.begin();
  t.after(() => w.stop());
  await w.done();
  assert.equal(asked, 1, 'begun twice, one check');
  await new Promise((r) => setTimeout(r, 200));
  w.stop();
  await w.done();
  const seen = asked;
  assert.ok(seen >= 3, `asked ${seen} times`);
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual([asked, w.notice(), w.ready(), w.signal.aborted], [seen, null, null, false], 'stopped: no more checks');
});

test('the coordinator and the machine install a new head and end to restart into it', async (t) => {
  for (const what of ['coordinator', 'machine']) {
    const { home } = workplace(t);
    const said = [];
    const seen = [];
    const w = watch(['work', what], { home, env: {}, current: A, git: head(B), source: '/s.git', say: (x) => said.push(x), install: fakeInstall(seen) });
    assert.equal(w.signal.aborted, false);
    w.begin();
    await w.done();
    assert.deepEqual(seen.map((s) => [s.home, s.source, s.revision]), [[home, '/s.git', B]]);
    assert.equal(w.signal.aborted, true, what);
    assert.deepEqual([w.ready().name, w.ready().dir], ['bbbbbbbbbbbb', '/h/.runline/versions/bbbbbbbbbbbb']);
    assert.deepEqual(said, [`runline bbbbbbbbbbbb is on main and installed: ${what} restarts into it${what === 'machine' ? ' once its attempts end' : ''}\n`]);
  }
});

test('the page and work local install a new head and say to restart, but do not end', async (t) => {
  for (const args of [['work', 'local'], ['--no-open']]) {
    const { home } = workplace(t);
    const said = [];
    const seen = [];
    const w = watch(args, { home, env: {}, current: A, git: head(B), source: '/s.git', say: (x) => said.push(x), install: fakeInstall(seen) });
    w.begin();
    await w.done();
    assert.deepEqual([seen.length, w.ready().name, w.signal.aborted], [1, 'bbbbbbbbbbbb', false], args.join(' '));
    assert.deepEqual(said, ['runline bbbbbbbbbbbb is on main and installed: restart to run it\n']);
    assert.deepEqual(w.notice(), { current: 'aaaaaaaaaaaa', latest: 'bbbbbbbbbbbb' });
  }
});

test('a clone someone works in (no REVISION) never installs and never ends', async (t) => {
  const { home } = workplace(t);
  const said = [];
  const w = watch(['work', 'coordinator'], { home, env: {}, current: null, git: head(B), say: (x) => said.push(x), install: noInstall });
  w.begin();
  t.after(() => w.stop());
  await w.done();
  assert.deepEqual([w.ready(), w.signal.aborted, w.notice(), said], [null, false, null, []]);
});

test('RUNLINE_UPDATE_CHECK=off: no check, no install, no restart', async (t) => {
  const { home } = workplace(t);
  cached(home, B);
  const w = watch(['work', 'coordinator'], { home, env: { RUNLINE_UPDATE_CHECK: 'off' }, current: A, git: () => assert.fail('git ran'), install: noInstall });
  w.begin();
  t.after(() => w.stop());
  await w.done();
  assert.deepEqual([w.notice(), w.ready(), w.signal.aborted, existsSync(join(home, '.runline/versions'))], [null, null, false, false]);
});

test('a failed check is said and changes nothing; a failed install is said and the command goes on', async (t) => {
  const { home } = workplace(t);
  const said = [];
  const bad = watch(['work', 'coordinator'], { home, env: {}, current: A, say: (x) => said.push(x), git: async () => ({ code: 128, err: 'fatal: no route\n', out: '' }), install: noInstall });
  bad.begin();
  t.after(() => bad.stop());
  await bad.done();
  assert.deepEqual([said, bad.signal.aborted], [['the check for a new version failed: fatal: no route\n'], false]);
  said.length = 0;
  const broken = watch(['work', 'machine'], { home: workplace(t).home, env: {}, current: A, say: (x) => said.push(x), git: head(B), install: async () => { throw new Error('bbbbbbbbbbbb does not run'); } });
  broken.begin();
  t.after(() => broken.stop());
  await broken.done();
  assert.deepEqual([said, broken.ready(), broken.signal.aborted], [['the update failed: bbbbbbbbbbbb does not run\n'], null, false]);
});

test('for real: a coordinator run from an install sees main move, installs the new head and is told to restart into it', async (t) => {
  const { top, home } = workplace(t);
  const main = branch(top);
  const said = [];
  const w = watch(['work', 'coordinator'], { home, env: {}, current: main.commits[0], source: main.source, say: (x) => said.push(x), every: 50 });
  w.begin();
  t.after(() => w.stop());
  await w.done();
  assert.equal(w.signal.aborted, false, 'main has not moved');
  const next = main.commit();
  for (let i = 0; i < 200 && !w.signal.aborted; i += 1) await new Promise((r) => setTimeout(r, 50));
  await w.done();
  assert.equal(w.signal.aborted, true);
  assert.deepEqual([w.ready().revision, readlinkSync(layout(home).current)], [next, `versions/${short(next)}`]);
  assert.deepEqual(said, [`runline ${short(next)} is on main and installed: coordinator restarts into it\n`]);
});
