// `runline work plan "<goal>" [--change <name>] [--agent <name>] [--root <folder>] [--again]` (part R):
// one `plan` attempt on this machine in a temporary worktree of the integration head, the change
// folder copied back and nothing else, checked, printed. It never edits work.yaml, never commits.

import { execFile } from 'node:child_process';
import { accessSync, constants, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { createRunner } from './attempt.js';
import { clock } from './clock.js';
import { git } from './git.js';
import { readProject } from './project.js';
import { RUNNERS, WORK_FILE, argvOf, WORK_SHAPES, buildQueue, formatProblem, planInstructions, planName, planProblems } from './core/index.js';
import { agentsOf } from './core/work-file.js';

/** The branch a plan starts from, in words: the integration branch, else what a folder with no remote holds. */
async function whatWasRead(root, project, integration) {
  if (project.ref.startsWith('origin/')) return integration;
  const why = (await git(root, ['remote', 'get-url', 'origin'])).code === 0 ? 'not on the remote yet' : 'this folder has no remote';
  if (project.ref !== 'HEAD') return `the local branch ${integration} (${why})`;
  const branch = (await git(root, ['branch', '--show-current'])).out.trim() || 'HEAD, on no branch';
  return `the current branch ${branch} (${integration} does not exist yet: runline work local makes it)`;
}

export const PLAN_HELP = `runline work plan: an agent writes one OpenSpec change for a goal; nothing runs.

  runline work plan "<goal>"
    --change <name>    the change's folder in openspec/changes (by default, the goal in a few words)
    --agent <name>     the agent of agents.use that plans (by default, agents.default)
    --again            ask the agent again for a change that has problems, telling it each one
    --root <folder>    the project's folder instead of the current one

The agent works in a temporary checkout of the integration branch; in a folder whose
remote does not hold it yet, of the local integration branch, else of the current branch,
and the command says which. Only the change's folder is copied back, and only when the agent wrote nothing else. The change is then
checked, and the command prints its problems, the run and owners lines to add to
${WORK_FILE}, and what would start. Listing the change in run is the approval.
It ends with 0 when the change passed every check, 1 otherwise, the change kept.
`;
const TRY = 'Try runline work plan --help\n';
const CHANGE = new RegExp(WORK_SHAPES.change, 'u');
const LOG_LINES = 20;

/** Whether a program is on the path given. */
function onPath(name, path = '') {
  return path.split(':').filter(Boolean).some((dir) => {
    try {
      accessSync(join(dir, name), constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
}

/** The files of a change folder, by path under it. */
function filesIn(folder) {
  const files = {};
  const walk = (dir, under) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(join(dir, entry.name), `${under}${entry.name}/`);
      else if (entry.isFile()) files[`${under}${entry.name}`] = readFileSync(join(dir, entry.name), 'utf8');
    }
  };
  walk(folder, '');
  return files;
}

/** `openspec validate <change>` when openspec is on the path: its problems, and what to say. */
function validate(root, change, env) {
  if (!onPath('openspec', env.PATH)) return Promise.resolve({ problems: [], said: 'openspec is not installed here: the change was not validated by it.' });
  return new Promise((done) => {
    execFile('openspec', ['validate', change, '--type', 'change', '--no-interactive'], { cwd: root, env, timeout: 60_000 }, (error, out, err) => {
      // its notes (telemetry) are not about the change
      const lines = `${out}\n${err}`.split('\n').map((line) => line.trim()).filter((line) => line && !/^Note:/.test(line));
      if (!error) return done({ problems: [], said: `openspec validate: ${lines.find((line) => /\bvalid\b/i.test(line)) ?? lines[0] ?? 'valid'}` });
      done({ problems: (lines.length ? lines : [error.message]).slice(0, 20).map((line) => ({ file: `openspec/changes/${change}`, line: null, message: `openspec validate: ${line}` })), said: null });
    });
  });
}

/** Runs the plan attempt in a temporary folder: its report, its log, and the files it changed with their text. */
async function attempt({ spec, env }) {
  const temp = mkdtempSync(join(tmpdir(), 'runline-plan-'));
  try {
    let ended;
    const end = new Promise((resolve) => {
      ended = resolve;
    });
    const runner = createRunner({ clock, folder: temp, env, onEnd: () => ended() });
    // the agent leads its own process group: a person who stops the command stops it too
    const stop = () => runner.stop(spec.id, 'person');
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, stop);
    runner.start(spec);
    await end.finally(() => {
      for (const signal of ['SIGINT', 'SIGTERM']) process.off(signal, stop);
    });
    const [report] = runner.report();
    const log = runner.logs().map((chunk) => chunk.text).join('').trimEnd().split('\n').slice(-LOG_LINES).join('\n');
    if (report.state !== 'done') return { report, log };
    const clone = join(temp, spec.project);
    const changed = (await git(clone, ['-c', 'core.quotePath=false', 'diff', '--name-only', '--no-renames', spec.from, report.head])).out.split('\n').filter(Boolean);
    const files = {};
    for (const path of changed) {
      const blob = await git(clone, ['cat-file', 'blob', `${report.head}:${path}`]);
      if (blob.code === 0) files[path] = blob.out;
    }
    return { report, log, changed, files };
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

const quoted = (key) => `"${key}"`;
/** The run list of work.yaml with the change added, as lines to write there. */
function runLines(work, change, waits) {
  const entries = [...work.run.map((one) => ({ change: one.change, waits: one.waits.map((w) => [w.task, `${w.after.change} ${w.after.task}`]) })),
    { change, waits: Object.entries(waits).flatMap(([task, afters]) => afters.map((after) => [task, `${change} ${after}`])) }];
  return ['run:', ...entries.map(({ change: name, waits: pairs }) => {
    if (!pairs.length) return `  - ${name}`;
    const by = new Map();
    for (const [task, after] of pairs) by.set(task, [...(by.get(task) ?? []), after]);
    const map = [...by].map(([task, afters]) => `${quoted(task)}: ${afters.length > 1 ? `[${afters.join(', ')}]` : afters[0]}`).join(', ');
    return `  - change: ${name}\n    waits: { ${map} }`;
  })];
}

const row = (label, lines) => lines.map((line, i) => `  ${i ? ' '.repeat(11) : label.padEnd(11)}${line}`);

/** What the coordinator would start once the change is listed, as `runline work check` says it. */
function startLines(work, change, owners, waits, tasks) {
  const listed = {
    ...work,
    run: [{ change, waits: Object.entries(waits).flatMap(([task, afters]) => afters.map((after) => ({ task, after: { change, task: after } }))) }],
    owners: owners ? { ...work.owners, [change]: owners } : work.owners,
  };
  const queue = buildQueue({ work: listed, tasks: { [change]: tasks } });
  const of = (id) => id.split('/').slice(1).join(' ');
  const why = { order: (w) => `after ${of(w.after)}, the task before it`, depends: (w) => `after ${of(w.after)}, which it waits for`, owner: (w) => `its folder ${w.folder} is taken by ${of(w.busy)}` };
  const start = queue.items.filter((item) => !item.wait).map((item) => `${change} ${item.task}, agent ${item.agent}`);
  return [
    'Once listed, the coordinator would start:',
    ...row('start', start.length ? start : ['nothing']),
    ...row('waiting', queue.items.filter((item) => item.wait).map((item) => `${change} ${item.task}: ${why[item.wait.kind](item.wait)}`)),
    ...row('person', queue.persons.map((p) => `${change} ${p.task} waits for a person: ${p.reason}`)),
    ...row('refused', queue.refused.map((r) => r.reason)),
    ...row('warned', (queue.warned ?? []).map((r) => r.reason)),
  ];
}

/**
 * Gives the exit code: 0 when the change passed every check, 1 otherwise (the change kept), 2 for
 * a wrong command line. 6.1, 6.2.
 * @param {string[]} args
 * @param {{ print: (text: string) => void, complain: (text: string) => void, cwd: string, hostname?: string, env?: Record<string, string> }} io
 * @returns {Promise<number>}
 */
export async function runPlan(args, io) {
  const { print, complain, cwd } = io;
  const env = io.env ?? process.env;
  let options;
  let goal;
  try {
    const parsed = parseArgs({ args, allowPositionals: true, options: {
      change: { type: 'string' }, agent: { type: 'string' }, root: { type: 'string' }, again: { type: 'boolean', default: false }, help: { type: 'boolean', short: 'h', default: false },
    } });
    options = parsed.values;
    if (options.help) {
      await print(PLAN_HELP);
      return 0;
    }
    goal = parsed.positionals.join(' ').trim();
    if (parsed.positionals.length !== 1 || !goal) throw new Error('Give the goal as one word, in quotes: runline work plan "Let maya export invoices as CSV"');
    if (options.change !== undefined && !CHANGE.test(options.change)) throw new Error('--change takes the name of a change: lower case letters, digits and dashes');
    if (options.root === '') throw new Error('--root needs a path');
  } catch (error) {
    await complain(`${error.message}\n${TRY}`);
    return 2;
  }
  const root = resolve(cwd, options.root ?? '.');
  const project = await readProject(root, { here: true });
  if (!project.work) {
    await complain(`${project.problems.map(formatProblem).join('\n')}\nThe project cannot be read on its integration branch. Nothing was started.\n`);
    return 1;
  }
  const { work } = project;
  const plan = agentsOf(work);
  const name = options.agent ?? plan.default;
  const agent = Object.hasOwn(plan.use, name) ? plan.use[name] : null;
  if (!agent) {
    await complain(`${name} is not an agent of agents.use: ${Object.keys(plan.use).join(', ')}.\n${TRY}`);
    return 2;
  }
  if (!RUNNERS[agent.runner].model) {
    await complain(`${name} is a ${agent.runner} agent: a ${agent.runner} cannot write a plan. Name an agent with a model.\n${TRY}`);
    return 2;
  }

  const change = options.change ?? planName(goal);
  const folder = `openspec/changes/${change}/`;
  const here = existsSync(join(root, folder));
  if ((await git(root, ['cat-file', '-e', `${project.integrationHead}:${folder.slice(0, -1)}`])).code === 0) {
    await complain(`${folder} exists already: choose another name with --change. Nothing was started.\n`);
    return 1;
  }
  if (here && !options.again) {
    await complain(`${folder} exists already: choose another name with --change, or ask again with --again. Nothing was started.\n`);
    return 1;
  }
  if (!here && options.again) {
    await complain(`${folder} is not in this folder: there is no plan to ask again. Nothing was started.\n`);
    return 1;
  }
  let again;
  if (options.again) {
    const files = filesIn(join(root, folder));
    const problems = [...planProblems({ change, files, work }).problems, ...(await validate(root, change, env)).problems];
    if (!problems.length) {
      await print(`${folder} passes every check: there is nothing to ask again. Nothing was started.\n`);
      return 0;
    }
    again = { problems, files };
  }

  const spec = {
    id: `${work.project}/${change}/plan/a1`, kind: 'plan', project: work.project, repo: project.remote, change, task: '', title: goal,
    branch: null, from: project.integrationHead, folders: [folder.slice(0, -1)], numbers: [], rules: project.rules,
    tests: { full: work.tests.full, folders: { ...work.tests.folders } },
    command: null,
    agent: { name, runner: agent.runner, model: agent.model ?? null, effort: agent.effort ?? null, argv: argvOf(agent) },
    timeLimitMs: work.agents.timeLimit.ms,
    removeEnv: [...work.guard.removeEnv], mergeEnv: [], blockHosts: [...work.guard.blockHosts], protect: [...work.guard.protect],
    account: null, base: null, findings: [], checks: [], research: null, found: null,
    instructions: planInstructions({ project: work.project, goal, change, work, rules: project.rules, again }),
  };
  await print(`Planning ${change} with ${name}, in a temporary checkout of ${await whatWasRead(root, project, work.integration)} at ${project.integrationHead.slice(0, 12)}.\n`);
  const ran = await attempt({ spec, env });
  if (ran.report.state !== 'done') {
    const reason = ran.report.state === 'requeued' ? (ran.report.why === 'usage' ? 'stopped at a usage limit' : 'was stopped')
      : ran.report.reason.kind === 'time-limit' ? `ran out of its time, ${work.agents.timeLimit.written}`
        : ran.report.reason.kind === 'no-commit' ? 'wrote nothing'
          : `ended with code ${ran.report.reason.code}`;
    await complain(`The planning agent ${reason}. Nothing was copied.${ran.log ? `\nThe end of its log:\n${ran.log}` : ''}\n`);
    return 1;
  }
  const outside = ran.changed.filter((path) => !path.startsWith(folder)).sort();
  if (outside.length) {
    await complain(`The planning agent wrote outside ${folder}: ${outside.join(', ')}. Nothing was copied.\n`);
    return 1;
  }

  const files = Object.fromEntries(Object.entries(ran.files).map(([path, text]) => [path.slice(folder.length), text]));
  if (again) rmSync(join(root, folder), { recursive: true, force: true });
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, folder, path)), { recursive: true });
    writeFileSync(join(root, folder, path), text);
  }

  const checked = planProblems({ change, files, work });
  const validated = await validate(root, change, env);
  const problems = [...checked.problems, ...validated.problems];
  const owners = checked.owners ?? {};
  await print([
    `${folder}: written by ${name}, ${problems.length ? `with ${problems.length === 1 ? 'one problem' : `${problems.length} problems`}.` : 'and it passed every check.'}`,
    ...(validated.said ? [validated.said] : []),
    '',
    `To run it, commit the change on ${work.integration} and write these in ${WORK_FILE} there:`,
    '',
    ...runLines(work, change, checked.waits),
    ...(Object.keys(owners).length ? ['owners:', `  ${change}:`, ...Object.entries(owners).map(([key, list]) => `    ${quoted(key)}: [${list.join(', ')}]`)] : []),
    '',
    ...startLines(work, change, checked.owners, checked.waits, files['tasks.md'] ?? ''),
    '',
    'Listing the change in run is the approval: nothing runs before it.',
    `Nothing was started, ${WORK_FILE} was not edited, and nothing was committed.`,
    '',
  ].join('\n'));
  if (!problems.length) return 0;
  const ask = ['runline work plan', JSON.stringify(goal), '--change', change, ...(options.agent ? ['--agent', options.agent] : []), ...(options.root ? ['--root', options.root] : []), '--again'].join(' ');
  await complain(`${problems.map((p) => `${p.file}${p.line ? `:${p.line}` : ''}: ${p.message}`).join('\n')}\n\n${problems.length === 1 ? 'One problem' : `${problems.length} problems`}: the change is kept for you to edit. Ask the agent again with them: ${ask}\n`);
  return 1;
}
