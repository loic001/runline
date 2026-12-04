// The planner, `runline work plan` (runline-runners, group 6): a change name from a goal, the
// instructions of a `plan` attempt, the checks of the change it wrote, and the command itself with
// a scripted planning agent (test/work/e2e/planner.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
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
