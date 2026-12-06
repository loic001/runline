// The planner, `runline work plan` (runline-runners, group 6): a change name from a goal, the
// instructions of a `plan` attempt, the checks of the change it wrote, and the command itself with
// a scripted planning agent (test/work/e2e/planner.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeRepo, gitSync, tasksMd } from './fakes/repo.js';
import { world } from './e2e/world.js';
import { runPlan } from '../../src/work/plan.js';
import { PLAN_NAME_MOST, planInstructions, planName, planProblems } from '../../src/work/core/plan.js';
import { WORK_SHAPES, agentsOf, readWork } from '../../src/work/core/work-file.js';

const TWO_RUNNERS = `version: 1
project: atlas
integration: integ/main
run: [billing]
people: [maya, sam]
tests:
  full: npm test
  folders:
    packages/db: npm test -w db
  named:
    e2e: npm run e2e
    types: npm run typecheck
agents:
  fixes: 2
  use:
    careful: { runner: claude, model: opus, effort: high }
    quick: { runner: codex, model: gpt-5-codex, effort: low }
    codegen: { runner: script, command: npm run db:generate }
  default: careful
  review: careful
`;
const workOf = (text = TWO_RUNNERS) => {
  const { work, problems } = readWork(text);
  assert.deepEqual(problems, []);
  return work;
};
const HEAD = (text) => text.split('\n\n')[0].split('\n');

// ---------------------------------------------------------------- 6.3

const input = (over = {}) => {
  const work = workOf();
  return { project: 'atlas', goal: 'Let maya export invoices as CSV', change: 'invoice-export', work, rules: 'Never deploy.\n', ...over };
};

test('6.3: the instructions begin with the six head lines, kind plan, the change folder as the one folder', () => {
  assert.deepEqual(HEAD(planInstructions(input())), [
    'project: atlas', 'change: invoice-export', 'task: ', 'kind: plan', 'folders: openspec/changes/invoice-export', 'numbers: ',
  ]);
});

test('6.3: the instructions give the goal, the declared agents with their runners and the named checks with their commands', () => {
  const text = planInstructions(input());
  assert.match(text, /Let maya export invoices as CSV/);
  for (const line of ['careful: claude, model opus, effort high (the default)', 'quick: codex, model gpt-5-codex, effort low', 'codegen: a script, npm run db:generate', 'e2e: npm run e2e', 'types: npm run typecheck']) {
    assert.ok(text.includes(line), `missing: ${line}\n${text}`);
  }
  assert.match(text, /\[agent: <name>\]/);
  assert.match(text, /\[check: <name>\]/);
  assert.match(text, /`\[research\]`: it writes openspec\/changes\/invoice-export\/research\/<task>\.md/);
  assert.match(text, /The rules of the project, word for word:\n\nNever deploy\./);
});

test('6.3: the rules a planner is given, in our words: read first, small tasks, a verify clause, groups together by default, waits, owners, no touching lines, nothing outside the folder', () => {
  const text = planInstructions(input());
  for (const rule of [
    /Read the repository before you write/,
    /one agent finishes it in minutes/,
    /, and verify /,
    /Groups run at the same time by default/,
    /A group waits for another only to use what it makes/,
    /## Owners/,
    /waits:/,
    /never next to each other/,
    /Write nothing outside openspec\/changes\/invoice-export\//,
    /Listing the change in run is the approval/,
  ]) assert.match(text, rule);
});

test('6.3: one agent and no named check: no tag is asked for, and the planner is told so', () => {
  const work = workOf('version: 1\nproject: atlas\nintegration: integ/main\nrun: [billing]\ntests:\n  full: npm test\n');
  const text = planInstructions(input({ work, rules: '' }));
  assert.doesNotMatch(text, /\[agent: <name>\]/);
  assert.doesNotMatch(text, /\[check: <name>\]/);
  assert.match(text, /The project declares one agent: write no \[agent: \] tag\./);
  assert.match(text, /The project declares no named check: write no \[check: \] tag\./);
  assert.match(text, /The project gives no rules of its own\./);
  assert.match(text, /Start no process of your own/);
});

test('6.3: asked again, the planner gets the problems with their lines and the files it wrote', () => {
  const again = {
    problems: [{ file: 'openspec/changes/invoice-export/tasks.md', line: 7, message: 'task 1.2 does not say how it is verified' }],
    files: { 'tasks.md': '# Tasks\n\n## 1. Store\n' },
  };
  const text = planInstructions(input({ again }));
  assert.match(text, /openspec\/changes\/invoice-export\/tasks\.md:7: task 1\.2 does not say how it is verified/);
  assert.match(text, /--- tasks\.md\n# Tasks\n\n## 1\. Store\n/);
});

// ---------------------------------------------------------------- 6.1: the name

test('6.1: a change name is the goal in lower case words joined by dashes, of the shape of a change', () => {
  assert.equal(planName('Let maya export invoices as CSV'), 'let-maya-export-invoices-as-csv');
  assert.equal(planName('  Exporter les factures d\'été (v2)!  '), 'exporter-les-factures-d-ete-v2');
});

test(`6.1: a long goal is cut at a word, ${PLAN_NAME_MOST} characters at most, and a goal of no word is named plan`, () => {
  const name = planName('Let maya and sam export every invoice of a month as one CSV file from the page');
  assert.equal(name, 'let-maya-and-sam-export-every-invoice-of');
  assert.ok(name.length <= PLAN_NAME_MOST);
  assert.equal(planName('x'.repeat(60)), 'x'.repeat(PLAN_NAME_MOST));
  assert.equal(planName('!!! ???'), 'plan');
  for (const goal of ['Let maya export invoices as CSV', 'x'.repeat(60), '!!!', '-- 9 lives --']) assert.match(planName(goal), new RegExp(WORK_SHAPES.change));
});

// ---------------------------------------------------------------- 6.2: the checks of a written change

const PLANS = join(import.meta.dirname, 'e2e', 'plans');
/** A prepared change of test/work/e2e/plans, by path under the change, with some files replaced. */
function filesOf(name, more = {}) {
  const files = {};
  const walk = (dir, under) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(join(dir, entry.name), `${under}${entry.name}/`);
      else files[`${under}${entry.name}`] = readFileSync(join(dir, entry.name), 'utf8');
    }
  };
  walk(join(PLANS, name), '');
  for (const [path, text] of Object.entries(more)) {
    if (text === null) delete files[path];
    else files[path] = text;
  }
  return files;
}
const where = (problems) => problems.map((p) => `${p.file.replace('openspec/changes/invoice-export/', '')}:${p.line ?? '-'}`);

test('6.2: the prepared plan has no problem, and its owners and waits are read from the design', () => {
  const { problems, owners, waits } = planProblems({ change: 'invoice-export', files: filesOf('good'), work: workOf() });
  assert.deepEqual(problems, []);
  assert.deepEqual(owners, { 1: ['db/csv'], 2: ['web/export'] });
  assert.deepEqual(waits, { '2.1': ['1.2'] });
});

test('6.2: a bad plan gives each problem with its file and line: no number, no verify, an unknown agent and check, a task outside its group, touching lines, a ticked box', () => {
  const { problems } = planProblems({ change: 'invoice-export', files: filesOf('bad'), work: workOf() });
  assert.deepEqual(where(problems), ['tasks.md:3', 'tasks.md:7', 'tasks.md:8', 'tasks.md:8', 'tasks.md:9', 'tasks.md:9', 'tasks.md:13']);
  const said = problems.map((p) => p.message).join('\n');
  for (const words of [/a task line without a number/, /task 1\.1 does not say how it is verified/, /agent fast, which agents\.use does not declare/, /tasks 1\.2 and 2\.1 touch/, /task 2\.1 is under the heading of group 1/, /check smoke, which tests\.named does not declare/, /task 2\.2 is ticked/]) {
    assert.match(said, words);
  }
});

test('6.2: a missing file, a design without owners, and owners that name no group or a folder of another change are problems', () => {
  const noOwners = filesOf('good', { 'design.md': '# Design\n\nNothing owned.\n', 'proposal.md': null });
  assert.deepEqual(planProblems({ change: 'invoice-export', files: noOwners, work: workOf() }).problems.map((p) => [where([p])[0], p.message]), [
    ['design.md:-', 'has no ## Owners section with a YAML block of the folders each group owns'],
    ['proposal.md:-', 'is missing: a change holds proposal.md, design.md and tasks.md'],
  ]);
  const design = '# Design\n\n## Owners\n\n```yaml\n"1": [db/csv]\n"3": [../out]\nwaits:\n  "2.1": "4.1"\n```\n';
  const owned = workOf(TWO_RUNNERS.replace('agents:', 'owners:\n  billing:\n    "1": [db/csv]\nagents:'));
  assert.deepEqual(planProblems({ change: 'invoice-export', files: filesOf('good', { 'design.md': design }), work: owned }).problems.map((p) => [where([p])[0], p.message]), [
    ['design.md:3', 'group 2 has no owner: every group with a task has an entry'],
    ['design.md:6', 'owners "1": db/csv is owned by billing 1 already'],
    ['design.md:7', 'owners "3": group 3 has no task'],
    ['design.md:7', 'owners "3": ../out is not a folder of the project (a path from its root, without ..)'],
    ['design.md:9', 'waits "2.1": 4.1 is not a task of this change'],
  ]);
});

test('6.2: research on a script agent waits for a person, so the plan names it', () => {
  const tasks = filesOf('good')['tasks.md'].replace('## 1. Writer', '## 1. Writer [agent: codegen]').replace('empty list', 'empty list [research]');
  const { problems } = planProblems({ change: 'invoice-export', files: filesOf('good', { 'tasks.md': tasks }), work: workOf() });
  assert.deepEqual(where(problems), ['tasks.md:5']);
  assert.match(problems[0].message, /is research on codegen, a script agent/);
});

// ---------------------------------------------------------------- 6.1, 6.2: the command, with a scripted planner

const PLANNER = join(import.meta.dirname, 'e2e', 'planner.mjs');
const PROJECT = `version: 1
project: atlas
integration: integ/main
run: [billing]
people: [maya, sam]
tests:
  full: npm test
  named:
    e2e: npm run e2e
owners:
  billing:
    "1": [db/store]
agents:
  rules: .runline/rules.md
  timeLimit: 10m
  use:
    careful: { runner: claude, command: "node ${PLANNER} {file}" }
    quick: { runner: codex, model: gpt-5-codex, effort: low }
    codegen: { runner: script, command: npm run db:generate }
    sketch: { runner: claude, command: "node ${PLANNER} {file}" }
  default: careful
`;
/** The PATH of the test without openspec, and a folder of programs put first when given. */
const pathWithout = (first) => [...(first ? [first] : []), ...process.env.PATH.split(':').filter((dir) => dir && !existsSync(join(dir, 'openspec')))].join(':');

function project() {
  const repo = fakeRepo({ files: {
    '.runline/work.yaml': PROJECT, '.runline/rules.md': 'Never deploy.\n', 'package.json': '{ "name": "atlas" }\n',
    'openspec/changes/billing/tasks.md': tasksMd([['1. Store', ['1.1 Add the accounts table, and verify a duplicate is refused', false]]]),
  } });
  const planner = mkdtempSync(join(tmpdir(), 'runline-planner-'));
  const plan = async (args, env = {}) => {
    const out = [];
    const err = [];
    const code = await runPlan(args, { print: (t) => out.push(t), complain: (t) => err.push(t), cwd: repo.folder, env: { PATH: pathWithout(), HOME: tmpdir(), PLANNER_DIR: planner, ...env } });
    return { code, out: out.join(''), err: err.join('') };
  };
  const told = () => (existsSync(planner) ? readdirSync(planner).sort().map((name) => readFileSync(join(planner, name), 'utf8')) : []);
  return { repo, plan, told, change: (name = 'invoice-export') => join(repo.folder, 'openspec/changes', name) };
}
const GOAL = 'Let maya export invoices as CSV';
const status = (repo) => repo.git('status', '--porcelain', '--untracked-files=all');

test('6.1, 6.2: a new change is copied, checked and printed with its owners, its run line and what would start; work.yaml is not edited and nothing is committed', async () => {
  const p = project();
  const before = { head: p.repo.head(), work: readFileSync(join(p.repo.folder, '.runline/work.yaml'), 'utf8') };
  const { code, out, err } = await p.plan([GOAL, '--change', 'invoice-export']);
  assert.equal(code, 0, err);
  assert.deepEqual(filesOf('good'), Object.fromEntries(Object.keys(filesOf('good')).map((path) => [path, readFileSync(join(p.change(), path), 'utf8')])));
  assert.equal(p.repo.head(), before.head);
  assert.equal(readFileSync(join(p.repo.folder, '.runline/work.yaml'), 'utf8'), before.work);
  assert.deepEqual(status(p.repo).split('\n').map((line) => line.slice(3).split('/').slice(0, 3).join('/')).filter((v, i, all) => all.indexOf(v) === i), ['openspec/changes/invoice-export']);
  for (const line of [
    'openspec/changes/invoice-export/: written by careful, and it passed every check.',
    'openspec is not installed here: the change was not validated by it.',
    'run:\n  - billing\n  - change: invoice-export\n    waits: { "2.1": invoice-export 1.2 }\n',
    'owners:\n  invoice-export:\n    "1": [db/csv]\n    "2": [web/export]\n',
    '  start      invoice-export 1.1, agent careful\n',
    '  waiting    invoice-export 1.2: after invoice-export 1.1, the task before it\n',
    '             invoice-export 2.1: after invoice-export 1.2, which it waits for\n',
    'Listing the change in run is the approval: nothing runs before it.',
    'Nothing was started, .runline/work.yaml was not edited, and nothing was committed.',
  ]) assert.ok(out.includes(line), `missing:\n${line}\nin:\n${out}`);
  assert.equal(err, '');
});

test('a folder with no remote plans from its local integration branch, or from the current branch when local has not made it, and says which', async () => {
  const p = project();
  p.repo.git('remote', 'remove', 'origin');
  const integ = p.repo.head('integ/main');
  const local = await p.plan([GOAL, '--change', 'invoice-export']);
  assert.equal(local.code, 0, local.out + local.err);
  assert.match(local.out, new RegExp(`^Planning invoice-export with careful, in a temporary checkout of the local branch integ/main \\(this folder has no remote\\) at ${integ.slice(0, 12)}\\.$`, 'm'));
  assert.ok(existsSync(join(p.change(), 'tasks.md')));

  const q = project();
  q.repo.git('remote', 'remove', 'origin');
  q.repo.git('checkout', '-q', 'main');
  q.repo.git('branch', '-q', '-D', 'integ/main');
  const head = q.repo.head();
  const current = await q.plan([GOAL, '--change', 'invoice-export']);
  assert.equal(current.code, 0, current.out + current.err);
  assert.match(current.out, new RegExp(`^Planning invoice-export with careful, in a temporary checkout of the current branch main \\(integ/main does not exist yet: runline work local makes it\\) at ${head.slice(0, 12)}\\.$`, 'm'));
  assert.ok(existsSync(join(q.change(), 'tasks.md')));
});

test('6.3: the scripted planner receives the goal, the declared agents and checks, and the rules of the project', async () => {
  const p = project();
  await p.plan([GOAL, '--change', 'invoice-export']);
  const [text] = p.told();
  assert.deepEqual(HEAD(text), ['project: atlas', 'change: invoice-export', 'task: ', 'kind: plan', 'folders: openspec/changes/invoice-export', 'numbers: ']);
  for (const line of [GOAL, 'careful: claude (the default)', 'quick: codex, model gpt-5-codex, effort low', 'codegen: a script, npm run db:generate', 'e2e: npm run e2e', 'Never deploy.']) {
    assert.ok(text.includes(line), `missing: ${line}`);
  }
});

test('6.1: without --change the name is a slug of the goal', async () => {
  const p = project();
  const { code } = await p.plan([GOAL]);
  assert.equal(code, 0);
  assert.ok(existsSync(join(p.change('let-maya-export-invoices-as-csv'), 'tasks.md')));
});

test('6.1: --agent names the agent that plans, and --root the project, from another folder', async () => {
  const p = project();
  const out = [];
  const code = await runPlan([GOAL, '--change', 'invoice-export', '--agent', 'sketch', '--root', p.repo.folder], { print: (text) => out.push(text), complain: (text) => out.push(text), cwd: tmpdir(), env: { PATH: pathWithout(), HOME: tmpdir() } });
  assert.equal(code, 0, out.join(''));
  assert.match(out.join(''), /^Planning invoice-export with sketch, in a temporary checkout of integ\/main at [0-9a-f]{12}\.$/m);
  assert.match(out.join(''), /^openspec\/changes\/invoice-export\/: written by sketch, and it passed every check\.$/m);
  assert.ok(existsSync(join(p.change(), 'tasks.md')));
});

test('6.1: a planner declared by its runner, model and effort runs its runner\'s line with them', async () => {
  const p = project();
  const bin = mkdtempSync(join(tmpdir(), 'runline-bin-'));
  const said = join(bin, 'argv.json');
  // `claude` on the path: it records its arguments, the instructions text as {text}, then plans
  writeFileSync(join(bin, 'claude'), `#!/bin/sh\n'${process.execPath}' -e 'const fs = require("fs"); const text = fs.readFileSync(process.env.RUNLINE_INSTRUCTIONS, "utf8"); fs.writeFileSync(process.argv[1], JSON.stringify(process.argv.slice(2).map((a) => (a === text ? "{text}" : a))))' '${said}' "$@"\nexec '${process.execPath}' '${PLANNER}' "$RUNLINE_INSTRUCTIONS"\n`);
  chmodSync(join(bin, 'claude'), 0o755);
  p.repo.write({ '.runline/work.yaml': PROJECT.replace('  default: careful\n', '    deep: { runner: claude, model: opus, effort: high }\n  default: careful\n') });
  p.repo.commit('atlas: a planner of the runner table');
  p.repo.git('push', '-q', 'origin', 'integ/main');
  const { code, out, err } = await p.plan([GOAL, '--change', 'invoice-export', '--agent', 'deep'], { PATH: pathWithout(bin) });
  assert.equal(code, 0, out + err);
  assert.deepEqual(JSON.parse(readFileSync(said, 'utf8')), ['-p', '{text}', '--model', 'opus', '--effort', 'high', '--output-format', 'stream-json', '--verbose']);
});

test('6.1: a planner that also writes outside the change copies nothing, names each file outside and ends with 1', async () => {
  const p = project();
  const { code, err } = await p.plan([GOAL, '--change', 'invoice-export'], { PLANNER: 'outside' });
  assert.equal(code, 1);
  assert.match(err, /The planning agent wrote outside openspec\/changes\/invoice-export\/: README\.md, package\.json\. Nothing was copied\./);
  assert.equal(existsSync(p.change()), false);
  assert.equal(status(p.repo), '');
});

test('6.1: a name already taken, in the folder or on the integration branch, is refused before any agent starts', async () => {
  const p = project();
  mkdirSync(p.change(), { recursive: true });
  const here = await p.plan([GOAL, '--change', 'invoice-export']);
  assert.deepEqual([here.code, here.err], [1, 'openspec/changes/invoice-export/ exists already: choose another name with --change, or ask again with --again. Nothing was started.\n']);
  const merged = await p.plan([GOAL, '--change', 'billing']);
  assert.deepEqual([merged.code, merged.err], [1, 'openspec/changes/billing/ exists already: choose another name with --change. Nothing was started.\n']);
  assert.deepEqual(p.told(), []);
});

test('6.2: a refused plan is kept, says each problem with its line, and is asked again with its problems', async () => {
  const p = project();
  const bad = await p.plan([GOAL, '--change', 'invoice-export'], { PLANNER: 'bad' });
  assert.equal(bad.code, 1);
  assert.equal(readFileSync(join(p.change(), 'tasks.md'), 'utf8'), filesOf('bad')['tasks.md']);
  assert.match(bad.err, /^openspec\/changes\/invoice-export\/tasks\.md:7: task 1\.1 does not say how it is verified/m);
  assert.match(bad.err, /^openspec\/changes\/invoice-export\/tasks\.md:8: tasks 1\.2 and 2\.1 touch/m);
  assert.match(bad.err, /7 problems: the change is kept for you to edit\. Ask the agent again with them: runline work plan "Let maya export invoices as CSV" --change invoice-export --again/);
  const again = await p.plan([GOAL, '--change', 'invoice-export', '--again']);
  assert.equal(again.code, 0, again.err);
  assert.equal(readFileSync(join(p.change(), 'tasks.md'), 'utf8'), filesOf('good')['tasks.md']);
  const [, second] = p.told();
  assert.match(second, /## Asked again/);
  assert.match(second, /openspec\/changes\/invoice-export\/tasks\.md:7: task 1\.1 does not say how it is verified/);
  assert.match(second, /--- tasks\.md\n# Tasks\n\n- \[ \] Read the old exporter/);
});

test('6.2: --again on a change that is not here is refused', async () => {
  const p = project();
  const { code, err } = await p.plan([GOAL, '--change', 'invoice-export', '--again']);
  assert.deepEqual([code, err], [1, 'openspec/changes/invoice-export/ is not in this folder: there is no plan to ask again. Nothing was started.\n']);
});

test('6.2: openspec on the path validates the copied change, and its refusal is a problem', async () => {
  const p = project();
  const bin = mkdtempSync(join(tmpdir(), 'runline-bin-'));
  writeFileSync(join(bin, 'openspec'), '#!/bin/sh\necho "openspec $*" >> "$(dirname "$0")/asked"\nif [ -e "$(dirname "$0")/refuse" ]; then echo "✗ invoice-export: specs: a requirement has no scenario"; exit 1; fi\necho "Change \'$2\' is valid"\n');
  chmodSync(join(bin, 'openspec'), 0o755);
  const valid = await p.plan([GOAL, '--change', 'invoice-export'], { PATH: pathWithout(bin) });
  assert.equal(valid.code, 0, valid.err);
  assert.match(valid.out, /openspec validate: Change 'invoice-export' is valid/);
  assert.equal(readFileSync(join(bin, 'asked'), 'utf8'), 'openspec validate invoice-export --type change --no-interactive\n');
  writeFileSync(join(bin, 'refuse'), '');
  const refused = await p.plan([GOAL, '--change', 'invoice-export-2'], { PATH: pathWithout(bin) });
  assert.equal(refused.code, 1);
  assert.match(refused.err, /^openspec\/changes\/invoice-export-2: openspec validate: ✗ invoice-export: specs: a requirement has no scenario$/m);
});

test('6.1: a planner that fails, or that writes nothing, copies nothing and ends with 1 with its log', async () => {
  const p = project();
  const failed = await p.plan([GOAL, '--change', 'invoice-export'], { PLANNER: 'fail' });
  assert.equal(failed.code, 1);
  assert.match(failed.err, /The planning agent ended with code 3\. Nothing was copied\./);
  assert.equal(existsSync(p.change()), false);
});

test('6.1: a planner that commits its plan itself is copied as one that does not', async () => {
  const p = project();
  const head = p.repo.head();
  const { code, err } = await p.plan([GOAL, '--change', 'invoice-export'], { PLANNER: 'commit' });
  assert.equal(code, 0, err);
  assert.equal(readFileSync(join(p.change(), 'tasks.md'), 'utf8'), filesOf('good')['tasks.md']);
  assert.equal(p.repo.head(), head);
});

test('6.1: a wrong command line ends with 2 and starts nothing: no goal, an unknown agent, a script agent', async () => {
  const p = project();
  assert.equal((await p.plan([])).code, 2);
  const unknown = await p.plan([GOAL, '--agent', 'clever']);
  assert.deepEqual([unknown.code, unknown.err], [2, 'clever is not an agent of agents.use: careful, quick, codegen, sketch.\nTry runline work plan --help\n']);
  const script = await p.plan([GOAL, '--agent', 'codegen']);
  assert.deepEqual([script.code, script.err], [2, 'codegen is a script agent: a script cannot write a plan. Name an agent with a model.\nTry runline work plan --help\n']);
  assert.deepEqual(p.told(), []);
});

// ---------------------------------------------------------------- end to end: nothing runs before the change is listed

test('e2e: a plan made while the coordinator runs places nothing until a person lists it in run on the integration branch, as the command printed', async (t) => {
  const w = world({ small: true });
  t.after(() => w.cleanup());
  const out = [];
  const code = await runPlan([GOAL, '--change', 'invoice-export'], { print: (text) => out.push(text), complain: (text) => out.push(text), cwd: w.root, env: { ...w.env, PATH: pathWithout() } });
  assert.equal(code, 0, out.join(''));
  const planned = (s) => s.list('attempts', (a) => a.item.startsWith('atlas/invoice-export/'));

  // the coordinator runs: billing merges, the plan is never placed
  await w.until(() => w.mergesOnBranch().length === 2);
  assert.deepEqual(planned(w.state), []);

  // a person commits the change and writes the lines the command printed, in a checkout of their own
  const said = out.join('');
  const person = mkdtempSync(join(tmpdir(), 'runline-person-'));
  gitSync(person, 'clone', '-q', '--branch', 'integ/main', w.repo.remote, 'atlas');
  const checkout = join(person, 'atlas');
  cpSync(join(w.root, 'openspec/changes/invoice-export'), join(checkout, 'openspec/changes/invoice-export'), { recursive: true });
  const run = said.match(/^run:\n(?: {2}.*\n)+/m)[0];
  const owners = said.match(/^owners:\n((?: {2}.*\n)+)/m)[1];
  const yaml = readFileSync(join(checkout, '.runline/work.yaml'), 'utf8').replace(/^run:\n(?: {2}.*\n)+/m, run).replace(/^owners:\n/m, `owners:\n${owners}`);
  assert.deepEqual(readWork(yaml).problems, []);
  writeFileSync(join(checkout, '.runline/work.yaml'), yaml);
  gitSync(checkout, 'add', '-A');
  gitSync(checkout, 'commit', '-q', '-m', 'List invoice-export');
  gitSync(checkout, 'push', '-q', 'origin', 'integ/main');

  // listed: its first task is placed, and the one that waits is not
  await w.until(() => planned(w.state).length > 0);
  assert.deepEqual([...new Set(planned(w.state).map((a) => a.item))], ['atlas/invoice-export/1.1']);
});

test('6.2: one folder given to two groups of the plan is a problem, as work.yaml would refuse it', () => {
  const design = '# Design\n\n## Owners\n\n```yaml\n"1": [db/csv]\n"2": [db/csv/]\n```\n';
  const { problems, owners } = planProblems({ change: 'invoice-export', files: filesOf('good', { 'design.md': design }), work: workOf() });
  assert.deepEqual(problems.map((p) => [where([p])[0], p.message]), [['design.md:7', 'owners "2": db/csv/ is owned by invoice-export 1 already']]);
  assert.deepEqual(owners, { 1: ['db/csv'], 2: [] });
});

test('6.1: a plan stopped by the person (SIGINT) stops its agent, copies nothing and ends with 1', async () => {
  const p = project();
  const dir = mkdtempSync(join(tmpdir(), 'runline-planner-'));
  const child = spawn(process.execPath, [join(import.meta.dirname, '../../bin/runline.js'), 'work', 'plan', GOAL, '--change', 'invoice-export', '--root', p.repo.folder], {
    env: { PATH: pathWithout(), HOME: tmpdir(), PLANNER: 'hang', PLANNER_DIR: dir }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let err = '';
  child.stderr.on('data', (text) => { err += text; });
  const ended = new Promise((resolve) => child.once('close', resolve));
  const pidFile = join(dir, 'pid');
  for (const end = Date.now() + 20_000; !existsSync(pidFile); await new Promise((r) => setTimeout(r, 20))) if (Date.now() > end) throw new Error('the planner never started');
  const pid = Number(readFileSync(pidFile, 'utf8'));
  child.kill('SIGINT');
  assert.equal(await ended, 1, err);
  assert.match(err, /The planning agent was stopped\. Nothing was copied\./);
  const alive = () => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };
  assert.equal(alive(), false, 'the planner was stopped with the command');
  assert.equal(existsSync(p.change()), false);
});
