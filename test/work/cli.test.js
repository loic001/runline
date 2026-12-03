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
    for (const name of ['coordinator', 'machine', 'sync', 'ctl', 'report', 'check', 'init']) assert.match(got.stdout, new RegExp(`^  runline work ${name}\\b`, 'm'), name);
  }
  assert.deepEqual(Object.keys(COMMANDS), ['check', 'init', 'coordinator', 'machine', 'sync', 'ctl', 'report']);
  assert.ok(WORK_HELP.includes('starts nothing'));
});

test('the help of runline names runline work', () => {
  assert.match(run('--help').stdout, /runline work/);
});

test('a subcommand that is not built yet says so, starts nothing and ends with 1', async () => {
  for (const name of ['coordinator', 'machine', 'sync', 'ctl', 'report']) {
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

test('work is a command only as the first word, and the two halves do not take each other\'s options', () => {
  // the board refuses the word anywhere else, and starts nothing
  for (const args of [['--no-open', 'work'], ['--json', 'work', 'check'], ['--demo', 'work']]) {
    const got = run(...args);
    assert.deepEqual([got.status, got.stdout], [2, ''], args.join(' '));
    assert.match(got.stderr, /work/);
  }
  // runline work refuses the options of the board, and no board starts
  for (const args of [['work', '--json'], ['work', '--demo'], ['work', '--port', '0'], ['work', 'check', '--json'], ['work', 'check', '--port', '0'], ['work', 'init', '--demo'], ['work', 'check', 'extra']]) {
    const got = run(...args);
    assert.deepEqual([got.status, got.stdout], [2, ''], args.join(' '));
    assert.doesNotMatch(got.stderr, /http:|token=/);
  }
});

test('the help of the board is what it was, with one line more for runline work', async () => {
  const { HELP } = await import('../../src/cli/args.js');
  const lines = HELP.split('\n');
  const added = lines.filter((line) => /runline work/.test(line));
  assert.deepEqual(added, ['  runline work         run the tasks of a project on your machines: runline work --help']);
  const before = lines.filter((line) => !added.includes(line)).join('\n').replace('--help, --version\n\n\n', '--help, --version\n\n');
  for (const option of ['--demo', '--port <number>', '--no-open', '--json', '--read-only', '--hosts <file>', '--root <folder>', '--json --metrics', '--projects <file>', '--help, --version']) assert.ok(before.includes(`    ${option}`) || before.includes(option), option);
  assert.match(before, /^runline: see where your coding agents are\.\n\n {2}runline {14}read this folder and open the timeline\n/);
  assert.match(before, /It reads, and answers on this machine only\. It writes one file,\nrunline\.answers\.md next to runline\.needs\.md, only when you press Apply\.\n$/);
  assert.equal(run('--help').stdout, HELP);
});
