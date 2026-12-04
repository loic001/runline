// .runline/work.yaml: what a project asks to build, and under which rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { WORK_FILE, describeWork, formatProblem, readWork } from '../../src/work/core/index.js';
import { AGENT_COMMAND_DEFAULT, agentsOf, mergeOf, reviewerOf, reviewsNote } from '../../src/work/core/work-file.js';
import { CLASSES, SECRETS, SECRET_PARTS, assertMarked, fixtures, plain } from './fixtures.js';

const ALL = fixtures('work');
const fixture = (name) => ALL.find((f) => f.name === `${name}.yaml`);
const read = (name) => plain(readWork(fixture(name).text));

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
    agents: { rules: null, timeLimit: { ms: 7_200_000, written: '2h' }, attempts: 3, command: null },
    guard: { removeEnv: [], mergeEnv: [], blockHosts: [], protect: ['.runline/'], forbid: [] },
    release: null,
  });
  assert.deepEqual(defaults, [
    { key: 'people', value: 'nobody: no task waits for a person by name' },
    { key: 'tests.folders', value: 'none: only the full suite is known' },
    { key: 'owners', value: 'none: no folder is owned' },
    { key: 'numbered', value: 'none: nothing is numbered' },
    { key: 'agents.rules', value: 'no file: agents get no rules of the project' },
    { key: 'agents.timeLimit', value: '2h' },
    { key: 'agents.attempts', value: '3' },
    { key: 'agents.command', value: 'the default agent, claude -p {text} --output-format stream-json --verbose' },
    { key: 'guard.removeEnv', value: 'nothing is removed from the environment of an agent' },
    { key: 'guard.mergeEnv', value: 'none: the merge suite and review get PATH, LANG, an empty HOME and TMPDIR only' },
    { key: 'guard.blockHosts', value: 'no host is blocked' },
    { key: 'guard.protect', value: '.runline/' },
    { key: 'guard.forbid', value: 'no ctl request is refused for the project' },
    { key: 'release', value: 'none: merged work is deployed nowhere' },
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
    agents: { rules: '.runline/rules.md', timeLimit: { ms: 7_200_000, written: '2h' }, attempts: 3, command: 'claude -p {text} --output-format stream-json --verbose' },
    guard: { removeEnv: ['PAYMENT_*', 'CLOUD_TOKEN'], mergeEnv: ['CI'], blockHosts: ['api.payments.example'], protect: ['.runline/', 'openspec/config.yaml'], forbid: ['retry deploy'] },
    release: { stages: [{ name: 'production', from: 'merges', deploy: { kind: 'command', command: 'npm run deploy' }, check: 'npm run check', soakMs: 600_000, approve: ['Ada'], rollback: 'npm run rollback' }] },
  });
});

test('a section written empty is not a default, and a default is told only for what is not written', () => {
  const { work, defaults, problems } = read('ok-nothing-to-run');
  assert.deepEqual(problems, []);
  assert.deepEqual(defaults.map((d) => d.key), ['agents.rules', 'agents.timeLimit', 'agents.attempts', 'agents.command', 'guard.removeEnv', 'guard.mergeEnv', 'guard.blockHosts', 'guard.protect', 'guard.forbid', 'release']);
  assert.deepEqual([work.run, work.people, work.guard.protect], [[], [], ['.runline/']]);
  const blocks = read('ok-blocks');
  assert.deepEqual(blocks.problems, []);
  assert.deepEqual(blocks.work.run[1], { change: 'search', waits: [{ task: '4.2', after: { change: 'billing', task: '2.4' } }, { task: '1', after: { change: 'billing', task: '1.1' } }] });
  assert.deepEqual([blocks.work.agents.timeLimit, blocks.work.guard.removeEnv, blocks.work.owners.billing], [{ ms: 5_400_000, written: '90m' }, [], { 2: ['packages/db'], 2.1: ['apps/api/src/billing'] }]);
  assert.deepEqual(blocks.defaults.map((d) => d.key), ['agents.rules', 'agents.attempts', 'agents.command', 'guard.mergeEnv', 'guard.protect', 'guard.forbid', 'release']);
});

test('a misspelled key is refused with its file, its line, its key and the nearest known key', () => {
  const { work, problems } = read('no-key-misspelled');
  assert.equal(work, null);
  assert.deepEqual(problems, [{ file: WORK_FILE, line: 7, key: 'guard.blockHost', message: 'runline does not know this key, did you mean blockHosts?', nearest: 'blockHosts' }]);
  assert.equal(formatProblem(problems[0]), '.runline/work.yaml:7  guard.blockHost: runline does not know this key, did you mean blockHosts?');
  assert.equal(readWork(fixture('no-key-misspelled').text, { file: 'apps/x/.runline/work.yaml' }).problems[0].file, 'apps/x/.runline/work.yaml');
});

test('a test command the shell cannot read, a quote left open, is refused with its key', () => {
  const text = (full) => `version: 1\nproject: atlas\nintegration: integ/main\nrun: [billing]\ntests:\n  full: ${full}\n  folders:\n    db: npm test -w db\n`;
  assert.deepEqual(readWork(text("npm test && npm run lint -- --grep 'a b'")).problems, []);
  const { problems } = readWork(text("npm test -- --grep 'a b"));
  assert.deepEqual(problems.map((p) => [p.line, p.key]), [[6, 'tests.full']]);
  assert.match(problems[0].message, /quote/);
});

test('a time limit written 2 is refused, naming the units it takes', () => {
  const [problem, ...more] = read('no-time-bare').problems;
  assert.deepEqual(more, []);
  assert.deepEqual([problem.line, problem.key], [7, 'agents.timeLimit']);
  assert.equal(problem.message, 'takes a time with its unit, as 90m or 2h: a number alone has no unit (s for seconds, m for minutes, h for hours)');
});

test('a time is written in seconds, minutes or hours, and read as milliseconds', () => {
  const { work, problems } = read('ok-seconds');
  assert.deepEqual(problems, []);
  assert.deepEqual(work.agents.timeLimit, { ms: 45_000, written: '45s' });
  assert.equal(work.release.stages[0].soakMs, 30_000);
  assert.deepEqual(read('ok-blocks').work.agents.timeLimit, { ms: 5_400_000, written: '90m' });
  assert.deepEqual(read('ok-smallest').work.agents.timeLimit, { ms: 7_200_000, written: '2h' });
});

test('guard.forbid names the ctl requests the project refuses: retry or hold, with the words of a task title (5.4)', () => {
  const base = 'version: 1\nproject: atlas\nintegration: integ/main\nrun: [billing]\ntests: { full: npm test }\n';
  const got = readWork(`${base}guard:\n  forbid: [retry deploy, hold]\n`);
  assert.deepEqual(got.problems, []);
  assert.deepEqual(got.work.guard.forbid, ['retry deploy', 'hold']);
  assert.deepEqual(readWork(base).work.guard.forbid, [], 'nothing is forbidden by default');
  assert.ok(readWork(base).defaults.some((d) => d.key === 'guard.forbid'));
  const wrong = readWork(`${base}guard:\n  forbid: [deploy now]\n`);
  assert.equal(wrong.work, null);
  assert.deepEqual(wrong.problems.map((p) => [p.line, p.key]), [[7, 'guard.forbid[1]']]);
  assert.match(wrong.problems[0].message, /retry or hold/);
});

test('a task may wait for several tasks of other changes, written as a list', () => {
  const got = readWork('version: 1\nproject: atlas\nintegration: integ/main\nrun:\n  - billing\n  - search\n  - change: web\n    waits: { "1.2": [billing 2.4, search 1.1], "1.3": billing 2.5 }\ntests: { full: npm test }\n');
  assert.deepEqual(got.problems, []);
  assert.deepEqual(got.work.run[2].waits, [
    { task: '1.2', after: { change: 'billing', task: '2.4' } },
    { task: '1.2', after: { change: 'search', task: '1.1' } },
    { task: '1.3', after: { change: 'billing', task: '2.5' } },
  ]);
  const unknown = readWork('version: 1\nproject: atlas\nintegration: integ/main\nrun:\n  - billing\n  - change: web\n    waits: { "1.2": [billing 2.4, search 1.1] }\ntests: { full: npm test }\n');
  assert.deepEqual(unknown.problems.map((p) => [p.line, p.message]), [[7, 'waits for a change that run does not list']]);
});

test('a value with the shape of a secret is refused, and never printed', () => {
  for (const name of ['no-secret-value', 'no-secret-key', 'no-many-at-once']) {
    const got = read(name);
    assert.equal(got.work, null);
    const said = JSON.stringify(got) + got.problems.map(formatProblem).join('\n');
    for (const part of SECRET_PARTS) assert.ok(!said.includes(part), `${name} prints ${part}`);
    assert.ok(got.problems.some((p) => /has the shape of a secret/.test(p.message)));
  }
  // also where the file is refused for another reason on the same value
  const twice = readWork(`version: 1\nproject: atlas\nintegration: integ/main\nrun: [billing]\ntests: { full: npm test }\n${SECRETS.__SK__}: 1\nagents: { timeLimit: ${SECRETS.__AWS__} }\n`);
  assert.ok(!SECRET_PARTS.some((part) => JSON.stringify(twice).includes(part)));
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

// The release section and the agent command (tasks 5b.1 and 5b.6).

test('the release stages are read in order, each with where it takes from, how it deploys and is checked, who approves', () => {
  const { work, defaults, problems } = read('ok-release');
  assert.deepEqual(problems, []);
  assert.deepEqual(work.release, {
    stages: [
      { name: 'development', from: 'merges', deploy: { kind: 'branch' }, check: 'npm run check:dev', soakMs: 0, approve: [], rollback: null },
      { name: 'staging', from: 'development', deploy: { kind: 'command', command: 'npm run deploy:staging' }, check: 'npm run check:staging', soakMs: 600_000, approve: [], rollback: 'npm run rollback:staging' },
      { name: 'production', from: 'staging', deploy: { kind: 'command', command: 'npm run deploy:prod' }, check: 'npm run check:prod', soakMs: 0, approve: ['maya'], rollback: null },
    ],
  });
  assert.equal(work.agents.command, 'node scripts/agent.mjs {file}');
  assert.deepEqual(defaults.filter((d) => d.key.startsWith('release.')), [
    { key: 'release.stages.development.from', value: 'merges: the first stage takes the newest merged commit' },
    { key: 'release.stages.development.soak', value: 'none: the commit passes when its check passes' },
    { key: 'release.stages.development.approve', value: 'nobody: deployed without a person' },
    { key: 'release.stages.development.rollback', value: 'the way back deploys the last commit that passed' },
    { key: 'release.stages.staging.approve', value: 'nobody: deployed without a person' },
    { key: 'release.stages.production.soak', value: 'none: the commit passes when its check passes' },
    { key: 'release.stages.production.rollback', value: 'the way back deploys the last commit that passed' },
  ]);
});

test('without a release section nothing is deployed, and without agents.command the default agent runs', () => {
  const { work, defaults } = read('ok-smallest');
  assert.equal(work.release, null);
  assert.equal(work.agents.command, null);
  assert.equal(AGENT_COMMAND_DEFAULT, 'claude -p {text} --output-format stream-json --verbose');
  assert.deepEqual(defaults.filter((d) => d.key.startsWith('release') || d.key === 'agents.command').map((d) => d.key), ['agents.command', 'release'], 'both are named, as every default is');
});

test('a stage that deploys without a check is refused, and the stage is named', () => {
  assert.deepEqual(read('no-release-check-missing').problems.map((p) => [p.line, p.key, p.message]), [
    [11, 'release.stages.staging.check', 'is missing'],
  ]);
});

test('an approver who is not a person of the file, and stages in a cycle, are refused with their lines', () => {
  assert.deepEqual(read('only-release-approver-unknown').problems.map((p) => [p.line, p.key, p.message]), [
    [15, 'release.stages.production.approve[2]', 'is not a person of people: only a person the file names approves a stage'],
  ]);
  assert.deepEqual(read('only-release-cycle').problems.map((p) => [p.line, p.key]), [[12, 'release.stages.staging.from'], [16, 'release.stages.production.from']]);
  assert.match(read('only-release-cycle').problems[0].message, /^is in a cycle of stages: no commit could ever reach it$/);
});

test('the release machine is not named in the work file', () => {
  const problem = read('no-release-shapes').problems.find((p) => p.key === 'release.runner');
  assert.equal(problem.message, 'machines go in .runline/fleet.yaml, which serves every project: the file of a project names none');
});

const RELEASE_LINES = [
  '  agents     no rules of the project, 2h at most for one attempt, 3 attempts for a task',
  '             agent: node scripts/agent.mjs {file}',
  '  release    development: the newest merge, deployed by its branch env/development, checked by npm run check:dev',
  '             staging: what development passed, deployed by npm run deploy:staging, checked by npm run check:staging for 10m, back by npm run rollback:staging',
  '             production: what staging passed, approved by maya, deployed by npm run deploy:prod, checked by npm run check:prod',
];

test('check tells the stages in order and the agent command, and the docs show what it tells', () => {
  const { work, defaults } = read('ok-release');
  const lines = describeWork(work, defaults, WORK_FILE);
  const at = lines.findIndex((line) => line.startsWith('  agents'));
  assert.deepEqual(lines.slice(at, at + 2).concat(lines.filter((line, i) => i > at && /^ {2}release| {13}\S+: (?:the newest|what)/.test(line))), RELEASE_LINES);
  // without the section, check says nothing of a release, and nothing of the agent: the default runs
  assert.ok(!describeWork(read('ok-smallest').work, [], WORK_FILE).some((line) => /release|agent:/.test(line)));
  const docs = readFileSync(join(import.meta.dirname, '../../docs/work.md'), 'utf8');
  for (const line of RELEASE_LINES.slice(2)) assert.ok(docs.includes(line), line);
  assert.ok(docs.includes('`agents.command`') && docs.includes(AGENT_COMMAND_DEFAULT));
});

// ---------------------------------------------------------------- agents and named checks (runline-runners 1.1)

test('1.1: a file without agents.use reads as before, and agentsOf gives its one agent with every default', () => {
  for (const name of ['ok-smallest', 'ok-whole', 'ok-release']) {
    const { work, defaults } = read(name);
    assert.deepEqual(Object.keys(work.agents), ['rules', 'timeLimit', 'attempts', 'command'], name);
    assert.deepEqual(Object.keys(work.tests), ['full', 'folders'], name);
    assert.ok(!defaults.some((d) => /^agents\.(use|default|review|fixes)$|^tests\.named$/.test(d.key)), name);
  }
  assert.deepEqual(agentsOf(read('ok-smallest').work), {
    use: { default: { name: 'default', runner: 'claude', model: null, effort: null, command: null } }, default: 'default', review: null, fixes: 2, named: {},
  });
  assert.equal(agentsOf(read('ok-release').work).use.default.command, 'node scripts/agent.mjs {file}', 'agents.command is the one agent');
});

test('1.1: the two-runner file of the design is read, with its named checks, its fix rounds and the defaults it names', () => {
  const { work, defaults, problems } = read('ok-agents');
  assert.deepEqual(problems, []);
  assert.deepEqual(work.tests.named, { e2e: 'npm run e2e', types: 'npm run typecheck' });
  assert.deepEqual(work.agents, {
    rules: '.runline/rules.md', timeLimit: { ms: 7_200_000, written: '2h' }, attempts: 3, command: null, fixes: 2,
    use: {
      careful: { name: 'careful', runner: 'claude', model: 'opus', effort: 'high', command: null },
      quick: { name: 'quick', runner: 'codex', model: 'gpt-5-codex', effort: 'low', command: null },
      codegen: { name: 'codegen', runner: 'script', model: null, effort: null, command: 'npm run db:generate' },
    },
    default: 'careful', review: 'careful',
  });
  assert.ok(!defaults.some((d) => d.key === 'agents.command'), 'agents.use is the agent: no default agent is named');
  const plan = agentsOf(work);
  assert.deepEqual([Object.keys(plan.use), plan.default, plan.review, plan.fixes, plan.named.e2e], [['careful', 'quick', 'codegen'], 'careful', 'careful', 2, 'npm run e2e']);
  const own = read('ok-agents-own-line');
  assert.deepEqual(own.problems, []);
  assert.deepEqual(agentsOf(own.work), {
    use: { local: { name: 'local', runner: 'opencode', model: 'qwen3-coder', effort: null, command: 'opencode run --model {model} --file {file}' } }, default: 'local', review: null, fixes: 0, named: {},
  });
  assert.deepEqual(own.defaults.filter((d) => d.key.startsWith('agents.')).map((d) => d.key), ['agents.rules', 'agents.timeLimit', 'agents.attempts', 'agents.default', 'agents.review']);
});

test('review fallback: with no machine holding an account of the other runner, the review runs on agents.review, else the default, and the note says why', () => {
  const plan = agentsOf(read('ok-agents').work);
  const claudeOnly = new Set(['claude', 'script']);
  assert.equal(reviewerOf(plan, 'careful', claudeOnly), 'careful', 'no account of codex: agents.review, though of the same runner');
  assert.equal(reviewerOf({ ...plan, review: 'quick' }, 'careful', claudeOnly), 'careful', 'agents.review cannot be placed either: the default');
  assert.equal(reviewerOf(plan, 'careful', new Set(['claude', 'codex', 'script'])), 'quick', 'an account of codex exists: the review waits for it as before, paused or busy');
  assert.equal(reviewerOf(plan, 'careful'), 'quick', 'no fleet given: as written');
  assert.equal(reviewsNote(plan, claudeOnly), 'reviews are not cross-runner: no machine of the fleet holds an account of codex, so the work of claude agents is reviewed by careful (claude)');
  assert.equal(reviewsNote(plan, new Set(['claude', 'codex', 'script'])), null);
  const one = { ...plan, use: { careful: plan.use.careful, codegen: plan.use.codegen } };
  assert.equal(reviewsNote(one, claudeOnly), null, 'one runner declared: nothing to say');
  assert.equal(reviewsNote(plan, new Set(['script'])), null, 'no account of either: nothing of theirs runs, the queue says so');
});

test('1.1: every refusal of agents and named checks names its file, its line and its key, all at once', () => {
  for (const name of ['no-agents-shapes', 'only-agents-unknown']) {
    const { work, problems } = readWork(fixture(name).text, { file: '.runline/work.yaml' });
    assert.equal(work, null);
    assertMarked(assert, fixture(name), problems);
    assert.ok(problems.every((p) => p.file === '.runline/work.yaml'));
  }
});

test('1.1: the review runs on an agent of another runner when the project has two, else on agents.review, else the default', () => {
  const plan = agentsOf(read('ok-agents').work);
  assert.equal(reviewerOf(plan, 'careful'), 'quick', 'claude work: the codex agent looks again');
  assert.equal(reviewerOf(plan, 'quick'), 'careful', 'codex work: agents.review, of another runner');
  assert.equal(reviewerOf(plan, 'codegen'), null, 'a script has no review attempt');
  const one = { ...plan, use: { careful: plan.use.careful, deep: { ...plan.use.careful, name: 'deep', model: 'opus-max' }, codegen: plan.use.codegen } };
  assert.equal(reviewerOf({ ...one, review: 'deep' }, 'careful'), 'deep', 'one runner: agents.review');
  assert.equal(reviewerOf({ ...one, review: null }, 'deep'), 'careful', 'one runner, no agents.review: the default');
  assert.equal(reviewerOf(agentsOf(read('ok-smallest').work), 'default'), 'default');
  const three = { ...plan, review: null, default: 'codegen', use: { codegen: plan.use.codegen, careful: plan.use.careful, quick: plan.use.quick, other: { ...plan.use.quick, name: 'other' } } };
  assert.equal(reviewerOf(three, 'quick'), 'careful', 'neither review nor default of another runner: the first such agent in the file');
});

// ---------------------------------------------------------------- merge.batch

test('merge.batch: a file without it reads as before and mergeOf gives one; written, it is read and mergeOf gives it', () => {
  const file = (merge) => `version: 1\nproject: atlas\nintegration: integ/main\nrun: [billing]\ntests:\n  full: npm test\n${merge}`;
  const none = readWork(file(''));
  assert.deepEqual(none.problems, []);
  assert.ok(!('merge' in none.work) && !none.defaults.some((d) => d.key.startsWith('merge')));
  assert.deepEqual(mergeOf(none.work), { batch: 1 });
  const three = readWork(file('merge:\n  batch: 3\n'));
  assert.deepEqual(three.problems, []);
  assert.deepEqual([three.work.merge, mergeOf(three.work)], [{ batch: 3 }, { batch: 3 }]);
  assert.deepEqual(mergeOf(readWork(file('merge: {}\n')).work), { batch: 1 });
});

test('merge.batch: 0, 6, a decimal, a word and an unknown key are refused with their key', () => {
  const file = (merge) => `version: 1\nproject: atlas\nintegration: integ/main\nrun: [billing]\ntests:\n  full: npm test\n${merge}`;
  for (const bad of ['0', '6', '2.5', 'many', '-1']) {
    const got = readWork(file(`merge:\n  batch: ${bad}\n`));
    assert.equal(got.work, null, bad);
    assert.deepEqual(got.problems.map((p) => p.key), ['merge.batch'], bad);
  }
  const typo = readWork(file('merge:\n  batches: 2\n'));
  assert.deepEqual(typo.problems.map((p) => [p.key, p.nearest]), [['merge.batches', 'batch']]);
});
