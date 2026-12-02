// .runline/work.yaml: what a project asks to build, and under which rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WORK_FILE, formatProblem, readWork } from '../../src/work/core/index.js';
import { CLASSES, assertMarked, fixtures } from './fixtures.js';

const ALL = fixtures('work');
const fixture = (name) => ALL.find((f) => f.name === `${name}.yaml`);
const read = (name) => readWork(fixture(name).text);

test('the five-line file is accepted, and the defaults it takes are named', () => {
  const { work, defaults, problems } = read('ok-smallest');
  assert.deepEqual(problems, []);
  assert.equal(fixture('ok-smallest').text.trim().split('\n').length, 5);
  assert.deepEqual(work, {
    version: 1,
    project: 'atlas',
    integration: 'integ/main',
    run: [{ change: 'billing', waits: [] }, { change: 'search', waits: [] }],
    people: [],
    tests: { full: 'npm test', folders: {} },
    owners: {},
    numbered: {},
    agents: { rules: null, timeLimit: { minutes: 120, written: '2h' }, attempts: 3 },
    guard: { removeEnv: [], blockHosts: [], protect: ['.runline/'] },
  });
  assert.deepEqual(defaults, [
    { key: 'people', value: 'nobody: no task waits for a person by name' },
    { key: 'tests.folders', value: 'none: only the full suite is known' },
    { key: 'owners', value: 'none: no folder is owned' },
    { key: 'numbered', value: 'none: nothing is numbered' },
    { key: 'agents.rules', value: 'no file: agents get no rules of the project' },
    { key: 'agents.timeLimit', value: '2h' },
    { key: 'agents.attempts', value: '3' },
    { key: 'guard.removeEnv', value: 'nothing is removed from the environment of an agent' },
    { key: 'guard.blockHosts', value: 'no host is blocked' },
    { key: 'guard.protect', value: '.runline/' },
  ]);
});

test('the whole file of the design is read, and takes no default', () => {
  const { work, defaults, problems } = read('ok-whole');
  assert.deepEqual([problems, defaults], [[], []]);
  assert.deepEqual(work, {
    version: 1,
    project: 'atlas',
    integration: 'integ/main',
    run: [{ change: 'billing', waits: [] }, { change: 'search', waits: [{ task: '4.2', after: { change: 'billing', task: '2.4' } }] }],
    people: ['Ada', 'Linus'],
    tests: { full: 'npm test', folders: { 'packages/db': 'npm test -w db' } },
    owners: { billing: { 2: ['packages/db', 'apps/api/src/billing'] } },
    numbered: { migrations: { folder: 'packages/db/migrations', name: 'NNNN_*.sql' } },
    agents: { rules: '.runline/rules.md', timeLimit: { minutes: 120, written: '2h' }, attempts: 3 },
    guard: { removeEnv: ['PAYMENT_*', 'CLOUD_TOKEN'], blockHosts: ['api.payments.example'], protect: ['.runline/', 'openspec/config.yaml'] },
  });
});

test('a section written empty is not a default, and a default is told only for what is not written', () => {
  const { work, defaults, problems } = read('ok-nothing-to-run');
  assert.deepEqual(problems, []);
  assert.deepEqual(defaults.map((d) => d.key), ['agents.rules', 'agents.timeLimit', 'agents.attempts', 'guard.removeEnv', 'guard.blockHosts', 'guard.protect']);
  assert.deepEqual([work.run, work.people, work.guard.protect], [[], [], ['.runline/']]);
  const blocks = read('ok-blocks');
  assert.deepEqual(blocks.problems, []);
  assert.deepEqual(blocks.work.run[1], { change: 'search', waits: [{ task: '4.2', after: { change: 'billing', task: '2.4' } }, { task: '1', after: { change: 'billing', task: '1.1' } }] });
  assert.deepEqual([blocks.work.agents.timeLimit, blocks.work.guard.removeEnv, blocks.work.owners.billing], [{ minutes: 90, written: '90m' }, [], { 2: ['packages/db'], 2.1: ['apps/api/src/billing'] }]);
  assert.deepEqual(blocks.defaults.map((d) => d.key), ['agents.rules', 'agents.attempts', 'guard.protect']);
});

test('a misspelled key is refused with its file, its line, its key and the nearest known key', () => {
  const { work, problems } = read('no-key-misspelled');
  assert.equal(work, null);
  assert.deepEqual(problems, [{ file: WORK_FILE, line: 7, key: 'guard.blockHost', message: 'runline does not know this key, did you mean blockHosts?', nearest: 'blockHosts' }]);
  assert.equal(formatProblem(problems[0]), '.runline/work.yaml:7  guard.blockHost: runline does not know this key, did you mean blockHosts?');
  assert.equal(readWork(fixture('no-key-misspelled').text, { file: 'apps/x/.runline/work.yaml' }).problems[0].file, 'apps/x/.runline/work.yaml');
});

test('a time limit written 2 is refused, naming the units it takes', () => {
  const [problem, ...more] = read('no-time-bare').problems;
  assert.deepEqual(more, []);
  assert.deepEqual([problem.line, problem.key], [7, 'agents.timeLimit']);
  assert.equal(problem.message, 'takes a time with its unit, as 90m or 2h: a number alone has no unit (m for minutes, h for hours)');
});

test('a value with the shape of a secret is refused, and never printed', () => {
  const secrets = ['tok_4f9a8b7c6d5e', 'sk-live-4f9a8b7c6d5e4f3a2b1c', 'hunter2hunter2', '0123456789abcdef0123456789abcdef', 'ghp_4f9a8b7c6d5e4f3a2b1c0d9e'];
  for (const name of ['no-secret-value', 'no-secret-key', 'no-many-at-once']) {
    const got = read(name);
    assert.equal(got.work, null);
    const said = JSON.stringify(got) + got.problems.map(formatProblem).join('\n');
    for (const secret of secrets) assert.ok(!said.includes(secret.slice(0, 8)), `${name} prints ${secret.slice(0, 8)}`);
    assert.ok(got.problems.some((p) => /has the shape of a secret/.test(p.message)));
  }
  // also where the file is refused for another reason on the same value
  const twice = readWork('version: 1\nproject: atlas\nintegration: integ/main\nrun: [billing]\ntests: { full: npm test }\nsk-live-4f9a8b7c6d5e4f3a2b1c: 1\nagents: { timeLimit: AKIAABCDEFGHIJKLMNOP }\n');
  assert.ok(!/4f9a8b|AKIA/.test(JSON.stringify(twice)));
  assert.deepEqual(twice.problems.map((p) => [p.line, p.key]), [[6, '(a key)'], [7, 'agents.timeLimit']]);
});

test('every problem of the file is given at once', () => {
  const { problems } = read('no-many-at-once');
  assert.deepEqual(problems.map((p) => [p.line, p.key]), [[7, 'agents.timeLimit'], [8, 'agents.attemps'], [10, 'guard.blockHost'], [11, 'guard.removeEnv[1]'], [12, 'machine']]);
  assert.ok(problems.every((p) => p.file === WORK_FILE));
});

test('an unknown version is refused alone: the rest of another version cannot be judged', () => {
  assert.deepEqual(read('no-version-unknown').problems.map((p) => [p.line, p.key, p.message]), [[1, 'version', 'runline reads version 1 of this file, not the version written here']]);
});

test('machines never appear in the file of a project', () => {
  for (const p of read('no-machines-here').problems) assert.match(p.message, /^machines go in \.runline\/fleet\.yaml, which serves every project: the file of a project names none$/);
});

test('when lines of the file were not read, nothing is said missing', () => {
  const got = readWork('version: 1\nproject: atlas\n\tintegration: integ/main\nrun: [billing]\n');
  assert.deepEqual(got.problems.map((p) => [p.line, p.message]), [[3, 'a tab: indent with spaces']]);
  assert.equal(got.work, null);
});

test('every fixture: the problems are the marked ones, with their lines, keys and words', () => {
  assert.deepEqual([...new Set(ALL.map((f) => f.kind))].sort(), [...CLASSES].sort());
  assert.ok(ALL.length >= 30);
  for (const f of ALL) {
    const got = readWork(f.text);
    if (f.kind === 'ok') {
      assert.deepEqual([got.problems, f.expected], [[], []], f.name);
      assert.ok(got.work, f.name);
    } else {
      assert.equal(got.work, null, f.name);
      assert.ok(f.expected.length, `${f.name} marks what it expects`);
      assertMarked(assert, f, got.problems);
    }
    assert.deepEqual(got.problems.map((p) => p.line), got.problems.map((p) => p.line).sort((a, b) => a - b), `${f.name}: in the order of the file`);
  }
});
