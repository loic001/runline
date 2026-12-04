// The planner's pure parts (runline-runners, part R): the name of a change from a goal, the
// instructions of a `plan` attempt, and the checks of the change it wrote.

import { RUNNERS } from './runners.js';
import { agentsOf } from './work-file.js';

/** The longest name `runline work plan` makes from a goal. */
export const PLAN_NAME_MOST = 40;

/**
 * A change name from a goal: lower case words joined by dashes, PLAN_NAME_MOST characters at most,
 * of the shape `WORK_SHAPES.change`. 6.1.
 * @param {string} goal
 * @returns {string}
 */
export function planName(goal) {
  throw new Error(`not built: 6.1 (planName ${goal})`);
}

const list = (lines) => lines.map((line) => `- ${line}`).join('\n');

/** One agent of `agents.use` in a line: its runner, model and effort, or a script's command. */
function agentLine(agent, plan) {
  const what = RUNNERS[agent.runner].line
    ? [agent.runner, agent.model && `model ${agent.model}`, agent.effort && `effort ${agent.effort}`].filter(Boolean).join(', ')
    : `a script, ${agent.command}`;
  return `${agent.name}: ${what}${agent.name === plan.default ? ' (the default)' : ''}`;
}

/** What the planner is told of the agents and checks it may name in tags. */
function tagLines(plan, change) {
  const agents = Object.values(plan.use);
  const checks = Object.entries(plan.named);
  const lines = [];
  if (agents.length > 1) {
    lines.push(
      'The project declares these agents. A task runs on the default unless its line or its group\'s heading ends with `[agent: <name>]`:',
      '',
      list(agents.map((agent) => agentLine(agent, plan))),
      '',
      `Give a task the agent that fits it: a script only for a task its command does whole, a cheaper model for plain work, a stronger one for subtle work. A task that only finds something out and writes it down ends with \`[research]\`: it writes openspec/changes/${change}/research/<task>.md and nothing else. A script never does research.`,
    );
  } else lines.push('The project declares one agent: write no [agent: ] tag.');
  lines.push('');
  if (checks.length) {
    lines.push(
      'The project declares these named checks. A task whose proof needs one ends with `[check: <name>]` (several: `[check: e2e, types]`); the runner runs it after the task\'s own tests:',
      '',
      list(checks.map(([name, command]) => `${name}: ${command}`)),
    );
  } else lines.push('The project declares no named check: write no [check: ] tag.');
  lines.push('', 'Name no other agent and no other check: a task that names one waits for a person.');
  return lines;
}

/**
 * The instructions file of a `plan` attempt: the six head lines (`kind: plan`), the goal, the house
 * rules of "Writing tasks.md" in docs/work.md, the agents and named checks work.yaml declares, and
 * the rules in our own words: groups run together by default, a group waits only to use what another
 * makes, each task proves its own work, a `## Owners` block in the design. Asked again, the problems
 * of the plan it wrote and its files. 6.3.
 * @param {{ project: string, goal: string, change: string, work: object, rules: string,
 *   again?: { problems: { file: string, line: number | null, message: string }[], files: Record<string, string> } }} input
 * @returns {string}
 */
export function planInstructions({ project, goal, change, work, rules, again }) {
  const plan = agentsOf(work);
  const folder = `openspec/changes/${change}/`;
  const tests = [work.tests.full, ...Object.values(work.tests.folders)].map((command) => `\`${command}\``).join(', ');
  const head = [`project: ${project}`, `change: ${change}`, 'task: ', 'kind: plan', `folders: ${folder.slice(0, -1)}`, 'numbers: '];
  const body = [
    `You plan; you do not build. Turn this goal into one OpenSpec change of the project ${project}:`,
    '',
    `  ${goal}`,
    '',
    `Write it in ${folder} and nowhere else. Agents will then do its tasks one by one, each in a fresh checkout, each knowing only its own task line, the change and the project. A person reads your plan, edits it, and lists the change in run in .runline/work.yaml on ${work.integration}. Listing the change in run is the approval: nothing runs before it.`,
    '',
    '## Read the repository before you write',
    '',
    `Read the README and the docs, openspec/specs and the other changes under openspec/changes, the code the goal touches, and how it is tested (${tests}). Name real files and real commands in the plan. When the goal is unclear, choose the reading the code supports and say why in the design: your input is closed and nobody will answer a question.`,
    '',
    '## The files of the change',
    '',
    list([
      'proposal.md: `## Why`, `## What Changes`, `## Impact`.',
      'specs/<capability>/spec.md: `## ADDED Requirements` (or MODIFIED, REMOVED), each `### Requirement: <name>` with a SHALL sentence and at least one `#### Scenario: <name>` of `- **WHEN** ...` and `- **THEN** ...` lines. The scenarios are what the tasks prove.',
      'design.md: the choices and why, what was left out, the risks. It ends with `## Owners`, described below.',
      'tasks.md: the tasks, as below.',
    ]),
    '',
    '## Tasks',
    '',
    '```markdown',
    '# Tasks',
    '',
    '## 1. Store',
    '',
    '- [ ] 1.1 Add the invoices table, and verify an invoice needs an account',
    '  - Note: the table of the design, nothing more.',
    '- [ ] 1.2 Add the CSV writer for one invoice, and verify its columns against the spec',
    '',
    '## 2. Page',
    '',
    '- [ ] 2.1 Add the export button, and verify the file it downloads is the writer\'s',
    '```',
    '',
    list([
      'One task a line: `- [ ] <group>.<number> <what to do>, and verify <what shows it is done>`. A note may follow on its own line, indented.',
      'Every task is under a `## <group>. <name>` heading, and its number starts with that group\'s number. No task outside a group, no box ticked.',
      'A task is small: one agent finishes it in minutes, in one commit. Split anything larger.',
      'Each task proves its own work: its verify clause names a test it writes or a command whose result shows the task done, checked on that task alone. No task that only writes the tests of another.',
      'The tasks of one group run one after the other, in the order of their numbers: put a task after the one whose work it uses.',
      'Groups run at the same time by default, each in its own folders. A group waits for another only to use what it makes; then say which task waits for which under `waits` (below). Never make a group wait for order\'s sake.',
      'Two task lines of different groups are never next to each other: a heading and a blank line between groups, so that two agents ticking their lines at once do not conflict.',
      'A task for a person goes in a group whose heading ends with `(a person)`. Name a person of the project in no other task.',
    ]),
    '',
    ...tagLines(plan, change),
    '',
    '## Owners',
    '',
    'design.md ends with a `## Owners` section holding one YAML block: by group, the folders only that group writes, so that groups that own disjoint folders run at the same time; and, when a task needs what a task of another group makes, `waits`:',
    '',
    '```yaml',
    '"1": [packages/db]',
    '"2": [apps/web/src/invoices]',
    'waits:',
    '  "2.1": "1.2"',
    '```',
    '',
    'Every group with a task has an entry. Two groups whose folders overlap never run together: give each group folders of its own when you can.',
    '',
    '## What you must leave',
    '',
    list([
      `The files above in ${folder}. Write nothing outside ${folder}: no other file of the repository created, changed or deleted. A plan that writes outside it is thrown away whole.`,
      'No commit is needed; do not push.',
      'Runline then checks the change: openspec validate, every task in a group and with a verify clause, the tags against the agents and checks above, no two lines of groups that run together next to each other. A plan with a problem is kept and shown with each problem and its line.',
    ]),
  ];
  if (again) {
    body.push(
      '',
      '## Asked again',
      '',
      'A plan was written for this goal and refused for these problems. Write the change again, whole, with each one fixed, and keep what was right:',
      '',
      list(again.problems.map((p) => `${p.file}${p.line ? `:${p.line}` : ''}: ${p.message}`)),
      '',
      'The files of that plan:',
      '',
      ...Object.entries(again.files).map(([path, text]) => `--- ${path}\n${text}`),
    );
  }
  const told = rules ? `The rules of the project, word for word:\n\n${rules}` : 'The project gives no rules of its own.\n';
  return `${head.join('\n')}\n\n${body.join('\n')}\n\n${told}`;
}

/**
 * The problems of a written change, each with its file and line: the tasks.md reader, its tags
 * against work.yaml, the neighbouring-lines rule; and the `owners` block its design proposes. 6.2.
 * @param {{ change: string, files: Record<string, string>, work: object }} input  files: by path under the change
 * @returns {{ problems: { file: string, line: number | null, message: string }[], owners: Record<string, string[]> | null }}
 */
export function planProblems(input) {
  throw new Error(`not built: 6.2 (planProblems ${input?.change})`);
}
