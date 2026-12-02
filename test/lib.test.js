import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eachLine, readText, folders } from '../src/adapters/lib/files.js';
import { run } from '../src/adapters/lib/run.js';
import { places } from '../src/adapters/lib/places.js';
import { parseTasks } from '../src/adapters/lib/tasks.js';
import { parseNotes } from '../src/adapters/lib/notes.js';
import { opaque, clean } from '../src/adapters/lib/text.js';

const top = realpathSync(mkdtempSync(join(tmpdir(), 'runline-lib-')));
test.after(() => rmSync(top, { recursive: true }));
const file = (name, content) => {
  writeFileSync(join(top, name), content);
  return join(top, name);
};
const lines = async (path, options) => {
  const out = [];
  for await (const line of eachLine(path, options)) out.push(line);
  return out;
};

test('lines come one by one, across pieces and letters of several bytes', async () => {
  const path = file('a.txt', `é1\n${'x'.repeat(50)}\n\n3`);
  assert.deepEqual(await lines(path, { piece: 7 }), [{ text: 'é1' }, { text: 'x'.repeat(50) }, { text: '' }, { text: '3', partial: true }]);
});

test('a read from the middle drops the first cut line', async () => {
  const path = file('b.txt', 'first\nsecond\nthird\n');
  assert.deepEqual(await lines(path, { from: 2 }), [{ text: 'second' }, { text: 'third' }]);
  assert.deepEqual(await lines(path, { from: 6 }), [{ text: 'second' }, { text: 'third' }]);
});

test('a line over the limit is told and not kept', async () => {
  const path = file('c.txt', `a\n${'x'.repeat(100)}\nb\n`);
  assert.deepEqual(await lines(path, { piece: 8, longest: 20 }), [{ text: 'a' }, { tooLong: true }, { text: 'b' }]);
  assert.deepEqual(await lines(file('d.txt', 'x'.repeat(100)), { piece: 8, longest: 20 }), [{ tooLong: true }]);
});

test('reading stops when asked', async () => {
  const path = file('e.txt', 'a\n'.repeat(100));
  await assert.rejects(lines(path, { signal: AbortSignal.abort() }));
});

test('a text file is read whole up to a limit; env files, folders and others are refused', async () => {
  assert.equal(await readText(file('f.md', 'hello')), 'hello');
  assert.equal(await readText(join(top, 'none.md')), null);
  await assert.rejects(readText(file('g.md', 'x'.repeat(100)), 10), /too large/);
  file('.env.local', 'A=1');
  assert.equal(await readText(join(top, '.env.local')), null);
  symlinkSync(join(top, '.env.local'), join(top, 'innocent.md'));
  assert.equal(await readText(join(top, 'innocent.md')), null);
  assert.equal(await readText(top), null);
  execFileSync('mkfifo', [join(top, 'pipe')]);
  assert.equal(await readText(join(top, 'pipe')), null);
});

test('folders lists folders only, sorted, and nothing for what is not there', async () => {
  mkdirSync(join(top, 'sub'));
  mkdirSync(join(top, 'sub', 'b'));
  mkdirSync(join(top, 'sub', 'a'));
  file('sub/x.txt', '');
  assert.deepEqual(await folders(join(top, 'sub')), ['a', 'b']);
  assert.deepEqual(await folders(join(top, 'nope')), []);
});

test('a command gives its output, null when it is not installed, and throws when it fails', async () => {
  assert.equal(await run(process.execPath, ['-e', 'console.log(1)'], { cwd: top }), '1\n');
  assert.equal(await run('runline-no-such-command', [], { cwd: top }), null);
  await assert.rejects(run(process.execPath, ['-e', 'console.error("first reason\\nmore");process.exit(3)'], { cwd: top }), /first reason$/);
});

test('a command does not inherit git variables', async () => {
  process.env.GIT_DIR = '/nowhere';
  assert.equal(await run(process.execPath, ['-e', 'console.log(process.env.GIT_DIR)'], { cwd: top }), 'undefined\n');
  delete process.env.GIT_DIR;
});

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=a', '-c', 'user.email=a@example.test', ...args], { cwd, stdio: 'pipe' });

test('places: the worktrees of a folder, with the same subfolder in each', async () => {
  const repo = join(top, 'repo');
  mkdirSync(join(repo, 'app'), { recursive: true });
  git(repo, 'init', '-q', '-b', 'main');
  writeFileSync(join(repo, 'app', 'x'), '');
  git(repo, 'add', '.');
  git(repo, 'commit', '-qm', 'x');
  git(repo, 'worktree', 'add', '-q', '-b', 'lane/one', join(top, 'one'));
  git(repo, 'worktree', 'add', '-q', '--detach', join(top, 'two'));
  assert.deepEqual((await places({ root: repo })).map((p) => [p.path, p.place]), [[repo, 'main'], [join(top, 'one'), 'lane/one'], [join(top, 'two'), 'two']]);
  assert.deepEqual((await places({ root: join(repo, 'app') })).map((p) => p.path), [join(repo, 'app'), join(top, 'one', 'app'), join(top, 'two', 'app')]);
  // the folder looked at comes first
  assert.equal((await places({ root: join(top, 'one') }))[0].place, 'lane/one');
});

test('places: without git, the folder alone', async () => {
  assert.deepEqual(await places({ root: join(top, 'sub') }), [{ path: join(top, 'sub'), place: 'sub' }]);
});

test('tasks: numbered, not numbered, nested, repeated', () => {
  const read = parseTasks('# T\n- [ ] 1.1 One\n  - [x] 1.2 Two\n* [X] Three\n1. [ ] Four\n- [~] 1.5 Five\n- [x]Six\n- [ ] 1.1 One again\n- plain\n');
  assert.deepEqual(read.map((t) => [t.id.replace(/^t-.*/, 't'), t.title, t.done]), [
    ['1.1', '1.1 One', false], ['1.2', '1.2 Two', true], ['t', 'Three', true], ['t', 'Four', false],
    ['1.5', '1.5 Five', false], ['t', 'Six', true], ['1.1-2', '1.1 One again', false],
  ]);
});

test('notes: list items with their detail, ticked ones left out', () => {
  assert.deepEqual(parseNotes('# Needs\n\n- First\n  more\n\n  and more\n- [ ] Second\n- [x] Answered\n  no\n* **Third**\n'), {
    notes: [{ title: 'First', detail: 'more\nand more' }, { title: 'Second', detail: null }, { title: '**Third**', detail: null }], unread: 0,
  });
});

test('notes: a heading with a text is a note, a heading over a list is not', () => {
  assert.deepEqual(parseNotes('# Blocked\n\n## Task 4\nTried twice.\nNeeds a key.\n\n## Others\n- Fifth\n').notes, [
    { title: 'Task 4', detail: 'Tried twice.\nNeeds a key.' }, { title: 'Fifth', detail: null },
  ]);
});

test('notes: a ticked item below a heading does not hide, and loose text is counted', () => {
  assert.deepEqual(parseNotes('loose\n\n- [x] a\n\nloose too\n<!-- c\n - d -->\n'), { notes: [], unread: 2 });
});

test('notes: lines that begin with "? " give the choices of their item, and are not its detail', () => {
  assert.deepEqual(parseNotes('- Lamp\n  Green or white.\n  ? Green | White |  | Green\n  ? Later\n- Pier\n  ? Yes|No\n- Name\n').notes, [
    { title: 'Lamp', detail: 'Green or white.', choices: ['Green', 'White', 'Later'] },
    { title: 'Pier', detail: null, choices: ['Yes', 'No'] },
    { title: 'Name', detail: null },
  ]);
});

test('notes: choices under a heading make it a note; a "?" without a space, or not indented below an item, is not a choice', () => {
  assert.deepEqual(parseNotes('# Needs\n\n## Deploy\n? Now | Later\n\n- Ask\n  ?Odd\n').notes, [
    { title: 'Deploy', detail: null, choices: ['Now', 'Later'] }, { title: 'Ask', detail: '?Odd' },
  ]);
  assert.deepEqual(parseNotes('- Ask\n? Yes | No\n'), { notes: [{ title: 'Ask', detail: null }], unread: 1 });
});

test('opaque ids are stable and do not show what they name', () => {
  assert.equal(opaque('a', 'b'), opaque('a', 'b'));
  assert.notEqual(opaque('a', 'b'), opaque('ab', ''));
  assert.match(opaque('/x/y'), /^[0-9a-f]{16}$/);
});

test('clean hides secrets, removes control characters and cuts', () => {
  assert.equal(clean('API_TOKEN=abc\u001b[31m x', 100), 'API_TOKEN=[hidden] x');
  assert.equal(clean('a'.repeat(50), 10).length, 10);
  assert.equal(clean(undefined, 10), null);
  assert.equal(clean('  ', 10), null);
});
