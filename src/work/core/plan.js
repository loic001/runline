// The planner's pure parts (runline-runners, part R): the name of a change from a goal, the
// instructions of a `plan` attempt, and the checks of the change it wrote.

import { PROCESS } from './attempts.js';
import { buildQueue, readTasks, touchingTicks } from './queue.js';
import { RUNNERS } from './runners.js';
import { WORK_SHAPES, agentsOf, sameFolder } from './work-file.js';
import { parseYaml } from './yaml.js';

/** The longest name `runline work plan` makes from a goal. */
export const PLAN_NAME_MOST = 40;

/**
 * A change name from a goal: lower case words joined by dashes, PLAN_NAME_MOST characters at most,
 * of the shape `WORK_SHAPES.change`. 6.1.
 * @param {string} goal
 * @returns {string}
 */
export function planName(goal) {
  const words = String(goal).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (!words) return 'plan';
  if (words.length <= PLAN_NAME_MOST) return words;
  const cut = words.slice(0, PLAN_NAME_MOST);
  // cut at a word when one ends before the most
  const whole = words[PLAN_NAME_MOST] === '-' || !cut.includes('-') ? cut : cut.slice(0, cut.lastIndexOf('-'));
  return whole.replace(/-+$/, '');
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
  return `${head.join('\n')}\n\n${body.join('\n')}\n\n${PROCESS}\n${told}`;
}

const REQUIRED = ['proposal.md', 'design.md', 'tasks.md'];
const CHECKBOX = /^\s*(?:[-*+]|\d+[.)])\s+\[(.)\]\s*(\S.*)$/;
const HEADING = /^##\s+(\S.*?)\s*$/;
const VERIFIED = /\bverif(?:y|ies|ied)\b/i;
const FOLDER = new RegExp(WORK_SHAPES.folder, 'u');
const TASK = new RegExp(WORK_SHAPES.task, 'u');
const GROUP = new RegExp(WORK_SHAPES.group, 'u');

/** The key of `owners` a task belongs to (`3.1` before `3`), or null, as the queue reads it. */
const ownerKey = (owners, task) => [task.split('.').slice(0, 2).join('.'), task.split('.')[0]].find((key) => Object.hasOwn(owners, key)) ?? null;

/**
 * The `## Owners` block of a design: by group, its folders, and `waits`, by task, the tasks it
 * waits for; with the problems of the block, each with its line in the design.
 */
function ownersOf(text, say) {
  const lines = text.split(/\r?\n/);
  const at = lines.findIndex((line) => /^##\s+Owners\s*$/i.test(line));
  if (at < 0) return say(null, 'has no ## Owners section with a YAML block of the folders each group owns');
  const open = lines.findIndex((line, i) => i > at && /^```/.test(line));
  const close = open < 0 ? -1 : lines.findIndex((line, i) => i > open && /^```\s*$/.test(line));
  if (open < 0 || close < 0 || lines.slice(at + 1, open).some((line) => HEADING.test(line))) return say(at + 1, 'has no YAML block under ## Owners');
  const { root, problems } = parseYaml(lines.slice(open + 1, close).join('\n'));
  for (const problem of problems) say(open + 1 + problem.line, `the owners block: ${problem.message}`);
  if (problems.length) return null;
  if (root?.kind !== 'map') return say(open + 2, 'the owners block is a map of groups to their folders');
  const owners = {};
  const waits = {};
  const values = (node) => (node.kind === 'list' ? node.items : [node]);
  for (const { key, line, value } of root.entries) {
    const where = (n) => open + 1 + n;
    if (key === 'waits') {
      if (value?.kind !== 'map') say(where(line), 'waits takes a map: a task, and the task it waits for');
      else for (const wait of value.entries) waits[wait.key] = { line: where(wait.line), after: values(wait.value).map((one) => ({ line: where(one.line), task: String(one.value ?? '') })) };
    } else if (!GROUP.test(key)) say(where(line), `owners "${key}" is not the number of a group, as "2"`);
    else if (value?.kind !== 'list') say(where(line), `owners "${key}" takes a list of folders`);
    else owners[key] = { line: where(line), folders: value.items.map((one) => ({ line: where(one.line), folder: String(one.value ?? '') })) };
  }
  return { at: at + 1, owners, waits };
}

/**
 * The problems of a written change, each with its file and line: the files it must hold, the
 * tasks.md reader (a number, a group, a verify clause, no box ticked), its tags against work.yaml,
 * the neighbouring-lines rule; and the `owners` and `waits` its design proposes, read and checked
 * against the tasks and the folders work.yaml already gives other changes. 6.2.
 * @param {{ change: string, files: Record<string, string>, work: object }} input  files: by path under the change
 * @returns {{ problems: { file: string, line: number | null, message: string }[], owners: Record<string, string[]> | null, waits: Record<string, string[]> }}
 */
export function planProblems({ change, files, work }) {
  const problems = [];
  const sayIn = (path) => (line, message) => {
    problems.push({ file: `openspec/changes/${change}/${path}`, line, message });
    return null;
  };
  for (const path of REQUIRED) if (!Object.hasOwn(files, path)) sayIn(path)(null, 'is missing: a change holds proposal.md, design.md and tasks.md');
  const text = files['tasks.md'] ?? '';
  const say = sayIn('tasks.md');
  const tasks = readTasks(text, change);
  if (Object.hasOwn(files, 'tasks.md') && !tasks.length) say(null, 'has no task');

  // the lines themselves: a number, a group heading of that number, said once
  const seen = new Map();
  let group = null;
  text.split(/\r?\n/).forEach((line, i) => {
    const heading = line.match(HEADING);
    if (heading) {
      group = heading[1].match(/^(\d+)\.?(?:\s|$)/)?.[1] ?? null;
      return;
    }
    const [, , rest] = line.match(CHECKBOX) ?? [];
    if (rest === undefined) return;
    const [number, ...title] = rest.split(/\s+/);
    const task = number.replace(/\.$/, '');
    if (!TASK.test(task) || !title.length) return say(i + 1, `a task line without a number: "${rest.slice(0, 80)}"`);
    if (seen.has(task)) return say(i + 1, `task ${task} is written twice, first on line ${seen.get(task)}`);
    seen.set(task, i + 1);
    const own = task.split('.')[0];
    if (group === null) say(i + 1, `task ${task} is under no group heading: put it under "## ${own}. <name>"`);
    else if (group !== own) say(i + 1, `task ${task} is under the heading of group ${group}: its number puts it in group ${own}`);
  });
  for (const task of tasks) {
    if (!VERIFIED.test(task.title)) say(task.line, `task ${task.task} does not say how it is verified: end it with ", and verify <what shows it done>"`);
    if (task.done) say(task.line, `task ${task.task} is ticked: a new plan has no done task`);
  }

  // the tags, as the queue reads them once the change is listed: an unknown agent or check, research on a script
  const alone = { ...work, run: [{ change, waits: [] }], owners: {} };
  for (const person of buildQueue({ work: alone, tasks: { [change]: text } }).persons) {
    if (person.line !== undefined) say(person.line, `task ${person.task} ${person.reason.replace(/: openspec\/changes\/\S+$/, '')}`);
  }

  // the owners the design proposes, checked as work.yaml will check them once written there
  const design = sayIn('design.md');
  const read = Object.hasOwn(files, 'design.md') ? ownersOf(files['design.md'], design) : null;
  let owners = null;
  const waits = {};
  if (read) {
    const open = tasks.filter((task) => !task.done);
    const numbers = new Set(tasks.map((task) => task.task));
    // a folder has one owner in work.yaml: of another change, or of another group of this plan
    const owned = new Map(Object.entries(work.owners).filter(([other]) => other !== change)
      .flatMap(([other, groups]) => Object.entries(groups).flatMap(([key, folders]) => folders.map((folder) => [sameFolder(folder), `${other} ${key}`]))));
    const bare = [...new Set(open.filter((task) => ownerKey(read.owners, task.task) === null).map((task) => task.group))];
    for (const one of bare) design(read.at, `group ${one} has no owner: every group with a task has an entry`);
    owners = {};
    for (const [key, { line, folders }] of Object.entries(read.owners)) {
      if (!tasks.some((task) => task.task === key || task.task.startsWith(`${key}.`))) design(line, `owners "${key}": ${key.includes('.') ? `${key} is no task or part of a group` : `group ${key} has no task`}`);
      owners[key] = [];
      for (const { line: at, folder } of folders) {
        if (!FOLDER.test(folder)) design(at, `owners "${key}": ${folder} is not a folder of the project (a path from its root, without ..)`);
        else if (owned.has(sameFolder(folder))) design(at, `owners "${key}": ${folder} is owned by ${owned.get(sameFolder(folder))} already`);
        else {
          owned.set(sameFolder(folder), `${change} ${key}`);
          owners[key].push(sameFolder(folder));
        }
      }
    }
    for (const [task, { line, after }] of Object.entries(read.waits)) {
      if (!numbers.has(task)) design(line, `waits "${task}" is not a task of this change`);
      for (const one of after) {
        if (!numbers.has(one.task)) design(one.line, `waits "${task}": ${one.task} is not a task of this change`);
        else if (numbers.has(task)) waits[task] = [...(waits[task] ?? []), one.task];
      }
    }
    // two lines of groups that run together, next to each other: their ticks conflict at merge
    const listed = { ...work, run: [{ change, waits: [] }], owners: { ...work.owners, [change]: owners } };
    for (const touch of touchingTicks({ work: listed, tasks: { [change]: text } })) {
      say(touch.line, `tasks ${touch.task} and ${touch.next} touch, and their groups run together: put a heading or a blank line between them`);
    }
  }
  problems.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : (a.line ?? 0) - (b.line ?? 0)));
  return { problems, owners, waits };
}
