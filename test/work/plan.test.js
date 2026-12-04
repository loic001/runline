// The planner, `runline work plan` (runline-runners, group 6): a change name from a goal, the
// instructions of a `plan` attempt, the checks of the change it wrote, and the command itself with
// a scripted planning agent (test/work/e2e/planner.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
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
