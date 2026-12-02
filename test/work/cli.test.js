// `runline work`: the half that will act. Today it only tells what it holds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { COMMANDS, WORK_HELP, workMain } from '../../src/work/cli.js';

const BIN = join(import.meta.dirname, '../../bin/runline.js');
const run = (...args) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', timeout: 20_000 });

const told = async (args) => {
  const out = [];
  const err = [];
  const code = await workMain(args, { print: (text) => out.push(text), complain: (text) => err.push(text), cwd: '/nowhere', hostname: 'box' });
  return { code, out: out.join(''), err: err.join('') };
};

test('runline work --help lists every subcommand, and so does runline work alone', () => {
  for (const args of [['work', '--help'], ['work', '-h'], ['work']]) {
    const got = run(...args);
    assert.deepEqual([got.status, got.stderr], [0, ''], args.join(' '));
    for (const name of ['coordinator', 'machine', 'sync', 'ctl', 'check', 'init']) assert.match(got.stdout, new RegExp(`^  runline work ${name}\\b`, 'm'), name);
  }
  assert.deepEqual(Object.keys(COMMANDS), ['check', 'init', 'coordinator', 'machine', 'sync', 'ctl']);
  assert.ok(WORK_HELP.includes('starts nothing'));
});

test('the help of runline names runline work', () => {
  assert.match(run('--help').stdout, /runline work/);
});

test('a subcommand that is not built yet says so, starts nothing and ends with 1', async () => {
  for (const name of ['coordinator', 'machine', 'sync', 'ctl']) {
    const got = await told([name, 'anything', '--at-all']);
    assert.deepEqual([got.code, got.out], [1, ''], name);
    assert.match(got.err, new RegExp(`runline work ${name} is not built yet`), name);
    assert.match(got.err, /Nothing was started/);
  }
  const real = run('work', 'coordinator');
  assert.deepEqual([real.status, real.stdout], [1, '']);
  assert.match(real.stderr, /not built yet/);
});

test('an unknown subcommand is refused with the nearest one', async () => {
  const got = await told(['chek']);
  assert.deepEqual([got.code, got.out], [2, '']);
  assert.match(got.err, /runline work does not know chek, did you mean check\?/);
  assert.match((await told(['zzzzzz'])).err, /does not know zzzzzz\n/);
  assert.match((await told(['--nothing'])).err, /--nothing/);
});

test('the board is as before: its options do not reach runline work, and work is not an option of it', () => {
  const got = run('--nothing');
  assert.equal(got.status, 2);
  assert.match(got.stderr, /--nothing/);
});
