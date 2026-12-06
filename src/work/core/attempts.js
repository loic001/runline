// What one attempt is told and what it proved (part C, tasks 4.2 to 4.5). Pure.

import { FOUND_LINES, WANTING, attemptBranch, attemptId } from './types.js';
import { agentsOf, reviewerOf } from './work-file.js';
import { RUNNERS, argvOf } from './runners.js';
import { researchPath } from './evidence.js';

/** @typedef {import('./types.js').Attempt} Attempt */
/** @typedef {import('./types.js').AttemptSpec} AttemptSpec */

const TICK = (task) => `- [x] ${task}`;

/** Whether a tasks.md ticks the task. */
export const isTicked = (tasksMd, task) => new RegExp(`^\\s*- \\[x\\] ${task.replaceAll('.', '\\.')}(?:\\s|$)`, 'm').test(tasksMd ?? '');

/** Whether a path is the task list of a change, `openspec/changes/<change>/tasks.md`. */
export const isTasksFile = (path) => /^openspec\/changes\/[^/]+\/tasks\.md$/.test(path);

const OPEN_TASK = /^(\s*- )\[ \]( .*)$/;

/** Whether `after` is `before` with one line changed: the open line of the task, ticked. */
function onlyItsTick(before, after, task) {
  const was = before.split('\n');
  const now = after.split('\n');
  if (was.length !== now.length) return false;
  const changed = was.flatMap((line, i) => (line === now[i] ? [] : [i]));
  if (changed.length !== 1) return false;
  const open = OPEN_TASK.exec(was[changed[0]]);
  return Boolean(open) && now[changed[0]] === `${open[1]}[x]${open[2]}` && isTicked(now[changed[0]], task);
}

/**
 * What a branch did to the task lists, against the one rule the runner and the merger share:
 * the only change a branch may make to any `openspec/changes/<change>/tasks.md` is its own
 * task's line going from `[ ]` to `[x]`. `files` are the task lists the branch changed, each
 * before and after (null when absent). `ticks`: its own line was ticked and nothing else of
 * that file changed; `others`: every task list changed in any other way.
 * @param {{ change: string, task: string, files: { path: string, before: string | null, after: string | null }[] }} input
 * @returns {{ file: string, ticks: boolean, others: string[] }}
 */
export function tasksChanges({ change, task, files }) {
  const file = `openspec/changes/${change}/tasks.md`;
  let ticks = false;
  const others = [];
  for (const { path, before, after } of files) {
    if (path === file && before !== null && after !== null && onlyItsTick(before, after, task)) ticks = true;
    else others.push(path);
  }
  return { file, ticks, others };
}

const globRe = (pattern) => new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '\0').replace(/\*/g, '[^/]*').replaceAll('\0', '.*')}$`);

/** The changed files that `protect` covers: a folder ending in /, a file, or a glob. */
export function protectedFiles(files, protect) {
  const covers = protect.map((p) => (p.endsWith('/') ? (f) => f.startsWith(p) : p.includes('*') ? (f) => globRe(p).test(f) : (f) => f === p || f.startsWith(`${p}/`)));
  return files.filter((f) => covers.some((c) => c(f)));
}

/** The test commands of the owned folders, or the full suite when none of them has one. */
export function ownedTests(spec) {
  const owned = Object.entries(spec.tests.folders)
    .filter(([folder]) => spec.folders.some((mine) => mine === folder || mine.startsWith(`${folder}/`)))
    .map(([, command]) => command);
  return owned.length ? [...new Set(owned)] : [spec.tests.full];
}

const numberWord = ({ resource, number, name }) => `${resource} ${name.match(/^\D*(\d+)/)?.[1] ?? number} (${name})`;
const list = (lines) => lines.map((line) => `- ${line}`).join('\n');

/**
 * The instructions file. It begins with these lines, which a scripted agent may read:
 *   project: atlas
 *   change: billing
 *   task: 2.2
 *   kind: work
 *   folders: packages/db, apps/api/src/billing
 *   numbers: migrations 0015 (0015_*.sql)
 * then a blank line, the task, what counts as done, and the project's rules word for word. 4.2.
 * @param {AttemptSpec & { base?: string | null, findings?: string[] }} spec
 * @returns {string}
 */
export function instructions(spec) {
  const tasks = `openspec/changes/${spec.change}/tasks.md`;
  // a research task's work is told `kind: research`; its fix stays a fix, told its document too
  const kind = spec.kind === 'work' && spec.research ? 'research' : spec.kind;
  const head = [
    `project: ${spec.project}`, `change: ${spec.change}`, `task: ${spec.task}`, `kind: ${kind}`,
    `folders: ${spec.folders.join(', ')}`, `numbers: ${spec.numbers.map(numberWord).join(', ')}`,
  ];
  const task = `${spec.task} ${spec.title}`;
  const bodies = { review: reviewBody, plan: planBody };
  const body = (bodies[spec.kind] ?? workBody)(spec, task, tasks);
  const rules = spec.rules ? `The rules of the project, word for word:\n\n${spec.rules}` : 'The project gives no rules of its own.\n';
  return `${head.join('\n')}\n\n${body}\n${PROCESS}\n${rules}`;
}

/**
 * Runline is the process around every agent: the plan, one fresh agent per task, the review, the
 * fixes, the tests and the merge. A second one inside a task (a workflow plugin that plans, keeps
 * its own list, spawns subagents and reviews) pays for all of it twice (Loïc, 2026-12-06).
 */
export const PROCESS = [
  'Runline runs the process around you: the plan is the tasks.md of the change, each task gets one fresh agent,',
  'and the review, the fixes, the tests and the merge are its. Work directly: read, change, run the tests, commit.',
  'Start no process of your own: no workflow or planning skill (pstack, Superpowers or another) unless the rules',
  'of the project below ask for one, no todo or plan file, no subagent, no worktree. A skill for one technique',
  '(a failing test first, a review of a diff) is fine when the rules ask for it.',
  '',
].join('\n');

function workBody(spec, task, tasks) {
  const lines = [
    `You are one fresh agent on one task of the project ${spec.project}. Work on this task only:`,
    '',
    `  ${task}    (change ${spec.change}, ${tasks})`,
    '',
    `Read the change's proposal, design and specs under openspec/changes/${spec.change}/ first.`,
  ];
  if (spec.research) lines.push('', `This task is research: answer it in writing, in the document ${spec.research}. Later tasks read it on the integration branch.`);
  if (spec.kind === 'fix') lines.push('', ...fixLines(spec));
  const done = spec.research
    ? [
      `your work committed on the branch checked out here (${spec.branch});`,
      `in that work, the document ${spec.research}, new and not empty;`,
      `the line of task ${spec.task} in ${tasks} ticked: "${TICK(spec.task)} ...";`,
      'nothing else changed: no code, no test, no other file.',
    ]
    : [
      `your work committed on the branch checked out here (${spec.branch});`,
      `in that work, the line of task ${spec.task} in ${tasks} ticked: "${TICK(spec.task)} ...";`,
      `the tests pass: ${ownedTests(spec).map((c) => `\`${c}\``).join(', ')};`,
      `no protected file changed${spec.protect.length ? `: ${spec.protect.join(', ')}` : ''}.`,
    ];
  lines.push(
    '',
    'Done means all of these, checked by the runner after you end, not by your word:',
    list(done),
    '',
    spec.research ? `Write the document ${spec.research} and tick the task, and nothing else.`
      : spec.folders.length ? `Touch only the folders this task owns: ${spec.folders.join(', ')}.` : 'This task owns no folder: keep to what the task names.',
  );
  if (spec.numbers.length) lines.push(`Use only the numbers reserved for you: ${spec.numbers.map(numberWord).join(', ')}.`);
  lines.push(
    'Your input is closed and nobody will answer a question: decide by the specs and say what you chose in the commit message.',
    'Do not push and do not deploy: the runner pushes your branch.',
  );
  return `${lines.join('\n')}\n`;
}

const indent = (text) => text.replace(/\n$/, '').split('\n').map((line) => `  ${line}`).join('\n');

/** What a fix is told, by the cause of what was found. A fix of a v1 order has only `findings`. */
function fixLines(spec) {
  const found = spec.found ?? { cause: 'review', findings: spec.findings ?? [] };
  const keep = 'Fix it from the work on this branch, keep the task ticked, and commit.';
  switch (found.cause) {
    case 'tests': return [`The tests were red after the work at ${spec.from}:`, '', indent(`$ ${found.command}\n${found.output}`), '', keep];
    case 'check': return [`The check ${found.name} was red after the work at ${spec.from}:`, '', indent(`$ ${found.command}\n${found.output}`), '', keep];
    case 'conflict': return [
      `The work at ${spec.from} does not merge into the integration branch, whose head is ${found.onto}. These files conflict:`,
      list(found.files),
      '',
      `Merge it in with \`git merge ${found.onto}\`, resolve each conflict so both sides' intent holds, and commit the merge.`,
      `Done also means ${found.onto} is in your history: the runner checks that it is in your history after you end.`,
    ];
    case 'merge': return [`The work at ${spec.from} was red once merged into the integration branch:`, '', indent(found.output), '', keep];
    default: return [`A review of commit ${spec.from} found these. Fix each one, keep the task ticked, and commit:`, list(found.findings)];
  }
}

/** A plan attempt (runline work plan): one OpenSpec change for a goal, its title, written in its folder only. */
function planBody(spec) {
  const folder = `openspec/changes/${spec.change}/`;
  return `${[
    `You are one fresh agent planning work for the project ${spec.project}. The goal:`,
    '',
    `  ${spec.title}`,
    '',
    `Write one OpenSpec change for it in ${folder}: a proposal, a design, the specs it changes, and its task list.`,
    `Write nothing outside ${folder}, and commit nothing: Runline copies that folder back and a person reads it.`,
    'Your input is closed and nobody will answer a question: decide, and say what you chose in the design.',
  ].join('\n')}\n`;
}

function reviewBody(spec, task, tasks) {
  const diff = spec.base ? `git diff ${spec.base} HEAD` : 'git show HEAD';
  return `${[
    `You are a fresh reviewer for one task of the project ${spec.project}:`,
    '',
    `  ${task}    (change ${spec.change}, ${tasks})`,
    '',
    `Read the work with \`${diff}\` and judge it against the task and the specs under openspec/changes/${spec.change}/.`,
    'Look for what the task asks and the work does not do, a task ticked without its work, a test that proves nothing, and a broken rule of the project.',
    'Change nothing and commit nothing.',
    '',
    'End your answer with one line per finding, each beginning "finding: ", or with the one line "review: clean".',
  ].join('\n')}\n`;
}

const removed = (patterns) => {
  const tests = patterns.map((p) => (p.endsWith('*') ? (name) => name.startsWith(p.slice(0, -1)) : (name) => name === p));
  return (name) => tests.some((t) => t(name));
};

/**
 * A copy of the environment without the names removeEnv lists (`PAYMENT_*` takes all that begin
 * so), with RUNLINE_ATTEMPT set. 4.2.
 * @param {Record<string, string>} env
 * @param {string[]} removeEnv
 * @param {string} attempt
 * @returns {Record<string, string>}
 */
export function attemptEnv(env, removeEnv, attempt) {
  const gone = removed(removeEnv);
  return { ...Object.fromEntries(Object.entries(env).filter(([name]) => !gone(name) && name !== 'RUNLINE_ATTEMPT')), RUNLINE_ATTEMPT: attempt };
}

/**
 * The environment of code an attempt wrote when it runs on the coordinator (the merge suite and
 * the merge review), built from nothing: never the coordinator's environment minus a list.
 * PATH and LANG from `source`, HOME and TMPDIR the folders given, git told to read no system
 * or global configuration (so no credential helper) and to ask for nothing, then the names
 * `keep` lists (the project's `guard.mergeEnv`), then without every name `remove` takes, and
 * `RUNLINE_ATTEMPT` set to the attempt whose code it is, so a ctl it calls is an attempt and never acts.
 * A machine builds the same for its own run of the full suite, so the merge can tell the two apart.
 * @param {Record<string, string | undefined>} source  the coordinator's environment
 * @param {{ keep: string[], remove: string[], home: string, tmp: string, attempt: string }} options
 * @returns {Record<string, string>}
 */
export function checkEnv(source, { keep, remove, home, tmp, attempt }) {
  const env = {
    PATH: source.PATH ?? '/usr/bin:/bin', LANG: source.LANG ?? 'C.UTF-8', HOME: home, TMPDIR: tmp,
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0',
  };
  for (const name of keep) if (typeof source[name] === 'string') env[name] = source[name];
  const gone = removed(remove);
  return { ...Object.fromEntries(Object.entries(env).filter(([name]) => !gone(name))), RUNLINE_ATTEMPT: attempt };
}

/**
 * The verdict of a work or fix attempt, from facts the runner read itself. 4.3.
 * `testsCommand`: the first red owned test; `checkRed`: the first red named check; `unmerged`: a fix
 * told a conflict whose head does not hold the integration head it was told; `research`: what
 * `researchProof` found wrong with a research attempt, which runs no test. A failure the fix loop
 * can follow (WANTING) keeps the pushed head, so a fix starts there. `evidence`: a record of each
 * command the runner ran, carried on the report, done or failed (runline-runners 5.1).
 * @param {{ timedOut: boolean, exitCode: number | null, newCommit: boolean, ticked: boolean, testsRan: boolean, testsGreen: boolean, testsOutput: string, testsCommand?: string, checkRed?: { name: string, command: string, output: string } | null, unmerged?: string | null, research?: import('./types.js').FailReason | null, checksGreen: boolean, checksOutput: string, head: string | null, pushed: boolean, tested?: { command: string, tree: string, env: string }[], evidence?: import('./types.js').Evidence[] }} facts
 * @returns {{ state: 'done', head: string, tested?: { command: string, tree: string, env: string }[], evidence?: import('./types.js').Evidence[] } | { state: 'failed', reason: import('./types.js').FailReason, head?: string, evidence?: import('./types.js').Evidence[] }}
 */
export function verdict(facts) {
  const proofs = [
    [!facts.timedOut, { kind: 'time-limit' }],
    [facts.exitCode === 0, { kind: 'exit', code: facts.exitCode ?? -1 }],
    [facts.newCommit, { kind: 'no-commit' }],
    [facts.ticked, { kind: 'not-ticked' }],
    [!facts.unmerged, { kind: 'conflict-unresolved', onto: facts.unmerged }],
    [!facts.research, facts.research],
    [facts.testsRan, { kind: 'tests-not-run' }],
    [facts.testsGreen, { kind: 'tests-red', output: facts.testsOutput, ...(facts.testsCommand && { command: facts.testsCommand }) }],
    [!facts.checkRed, { kind: 'named-check-red', ...facts.checkRed }],
    [facts.checksGreen, { kind: 'checks-red', output: facts.checksOutput }],
    [facts.pushed && Boolean(facts.head), { kind: 'checks-red', output: 'the branch could not be pushed' }],
  ];
  const evidence = facts.evidence?.length ? { evidence: facts.evidence } : {};
  const broken = proofs.find(([held]) => !held);
  if (broken) {
    const reason = broken[1];
    return Object.hasOwn(WANTING, reason.kind) && facts.pushed && facts.head ? { state: 'failed', reason, head: facts.head, ...evidence } : { state: 'failed', reason, ...evidence };
  }
  return { state: 'done', head: facts.head, ...(facts.tested?.length && { tested: facts.tested }), ...evidence };
}

const lastLines = (text, most = FOUND_LINES) => text.replace(/\n$/, '').split('\n').slice(-most).join('\n');

/**
 * What a fix that follows an attempt is told, when the attempt was found wanting: a review with
 * findings, or a failure of WANTING that kept its pushed head. Null otherwise.
 * @param {Attempt} attempt
 * @returns {import('./types.js').Found | null}
 */
export function foundOf({ life }) {
  if (life.state === 'reviewed') return life.findings.length ? { cause: 'review', findings: [...life.findings] } : null;
  if (life.state !== 'failed' || !life.head || !Object.hasOwn(WANTING, life.reason.kind)) return null;
  const { reason } = life;
  switch (reason.kind) {
    case 'tests-red': return { cause: 'tests', command: reason.command ?? '', output: lastLines(reason.output) };
    case 'named-check-red': return { cause: 'check', name: reason.name, command: reason.command, output: lastLines(reason.output) };
    case 'conflict': return { cause: 'conflict', onto: reason.onto, files: [...reason.files] };
    default: return { cause: 'merge', output: lastLines(reason.output) };
  }
}

/**
 * What an item needs next, from its attempts and its last control. The attempt policy, in one
 * place (the fix loop of types.js): work, then review; an attempt found wanting (findings, red
 * tests, a red check, a conflict, a red merge) gets a fix from its own head while fewer than
 * `fixes` fix rounds have ended since the last work; past them, one failure; `allowed` failures
 * (after the last retry) stop the item; a requeue counts nothing; a clean review sends it to the
 * merge. 4.4, 4.5; runline-runners 3.2.
 * @param {{ attempts: Attempt[], control: import('./types.js').Control | null, allowed: number, fixes?: number }} input
 * @returns {{ kind: 'run', run: import('./types.js').AttemptKind, n: number, from: string | null, base?: string | null, findings?: string[], found?: import('./types.js').Found }
 *   | { kind: 'wait' }
 *   | { kind: 'merge', attempt: string }
 *   | { kind: 'stopped', reason: string }}
 *   from null: the item's start commit, the integration head. A fix after a review is given
 *   `findings`; after any other cause, `found`.
 */
export function nextRun({ attempts, control, allowed, fixes = 1 }) {
  const sorted = attempts.toSorted((a, b) => a.n - b.n);
  const n = (sorted.at(-1)?.n ?? 0) + 1;
  if (control?.kind === 'hold') return { kind: 'wait' };
  if (control?.kind === 'stop') return { kind: 'stopped', reason: `stopped by ${control.by}: ${control.reason}` };
  if (sorted.some((a) => a.life.state === 'ordered' || a.life.state === 'running')) return { kind: 'wait' };

  // Fold the attempts in order into what the item wants next. A review of another head than the
  // one wanted is stale and changes nothing.
  const since = control?.kind === 'clear' ? control.afterAttempt : 0;
  let failures = 0;
  let last = null;
  let rounds = 0; // fix attempts ended since the last work attempt ended
  const fresh = { run: 'work', from: null, base: null };
  let want = fresh;
  const fail = (attempt, reason) => {
    if (attempt.n > since) {
      failures += 1;
      last = reason;
    }
  };
  for (const a of sorted) {
    const { life } = a;
    if (a.kind === 'review') {
      if (want.run !== 'review' || a.from !== want.from) continue;
      if (life.state === 'failed') fail(a, life.reason);
      if (life.state === 'done') fail(a, { kind: 'wrong-end', of: 'review' }); // a review ends reviewed: its machine said otherwise
      if (life.state !== 'reviewed') continue;
      if (!life.findings.length) want = { merge: want.of };
      else if (rounds < fixes) want = { run: 'fix', from: want.from, base: want.base, findings: [...life.findings] };
      else {
        fail(a, { kind: 'findings-after-fix', findings: life.findings });
        want = fresh;
      }
      continue;
    }
    if (life.state === 'requeued') {
      // A lost work or fix runs again from the last commit its machine reported pushed.
      if (a.kind === 'work') want = { run: 'work', from: a.pushed ?? want.from, base: want.base ?? a.from };
      else if (want.run === 'fix') want = { ...want, from: a.pushed ?? want.from };
      continue;
    }
    rounds = a.kind === 'work' ? 0 : rounds + 1;
    const base = a.kind === 'work' ? want.base ?? a.from : want.base;
    const found = foundOf(a);
    // a script's work is never reviewed: it goes to the merge, which still runs the suite and its review (4.1)
    if (life.state === 'done') want = a.spec?.agent?.runner === 'script' ? { merge: a.id } : { run: 'review', from: life.head, base, of: a.id };
    else if (found && rounds < fixes) want = { run: 'fix', from: life.head, base, found };
    else {
      // a work or fix never ends reviewed: its machine said what cannot be, which counts as a failure
      fail(a, life.state === 'failed' ? life.reason : { kind: 'wrong-end', of: a.kind });
      want = fresh;
    }
  }
  if (failures >= allowed) return { kind: 'stopped', reason: `${failures} failure${failures === 1 ? '' : 's'}, the last: ${failWords(last)}` };
  if (want.merge) return { kind: 'merge', attempt: want.merge };
  if (want.run === 'work') return { kind: 'run', run: 'work', n, from: want.from };
  if (want.run === 'review') return { kind: 'run', run: 'review', n, from: want.from, base: want.base };
  return { kind: 'run', run: 'fix', n, from: want.from, base: want.base, ...(want.found ? { found: want.found } : { findings: want.findings }) };
}

/** A failure's reason in words, for the status and the stopped item. */
export function failWords(reason) {
  switch (reason?.kind) {
    case 'time-limit': return 'time limit';
    case 'exit': return `the agent ended with code ${reason.code}`;
    case 'no-commit': return 'no commit';
    case 'not-ticked': return 'a commit without the task ticked';
    case 'tests-not-run': return 'the tests did not run';
    case 'tests-red': return 'the tests were red';
    case 'named-check-red': return `the check ${reason.name} was red`;
    case 'conflict': return `the merge stopped on a conflict in ${reason.files.join(', ')}`;
    case 'conflict-unresolved': return `the fix of a conflict did not merge ${reason.onto.slice(0, 12)}`;
    case 'research-scope': return `a research task changed files other than its document: ${reason.files.join(', ')}`;
    case 'research-empty': return `a research task left no new document at ${reason.path}, or an empty one`;
    case 'checks-red': return `the checks were red: ${reason.output}`;
    case 'findings-after-fix': return `findings after the fix: ${reason.findings.join('; ')}`;
    case 'red-merge': return 'red after the merge';
    case 'refused-merge': return `the merge was refused: ${reason.output}`;
    case 'wrong-end': return `its machine reported an end that does not fit a ${reason.of} attempt`;
    default: return 'unknown';
  }
}

const NO_VERDICT = 'the review ended without a verdict: no "finding: " line and no "review: clean" line';

/**
 * What a review said, from the messages its runner's reader gives (core/runners.js `readLine`):
 * Claude's result, Codex's agent messages, the plain lines of another. Each "finding: " line is a
 * finding; "review: clean" alone is none; neither is a finding of its own, so a silent review
 * never passes. 4.4; runline-runners 2.3.
 * @param {string[]} messages
 * @returns {string[]}
 */
export function findingsOf(messages) {
  const said = messages.flatMap((message) => message.split('\n'));
  const findings = said.map((line) => line.match(/^\s*finding:\s*(.*?)\s*$/i)?.[1]).filter(Boolean);
  if (findings.length) return findings;
  return said.some((line) => /^\s*review:\s*clean\s*$/i.test(line)) ? [] : [NO_VERDICT];
}

/**
 * The agent an order names: the task's, or for a review one of another runner when the project
 * declares two (reviewerOf); a script's work is reviewed by the reviewer of the default agent.
 * Null when no agent can read a review (a project of scripts only). 2.2.
 * @param {import('./types.js').AgentPlan} plan
 * @param {string | undefined} name  the item's agent; none: the default
 * @param {import('./types.js').AttemptKind} kind
 * @returns {import('./types.js').AgentOrder | null}
 */
function agentOrder(plan, name, kind, runners) {
  const worker = name ?? plan.default;
  const chosen = kind !== 'review' ? worker : reviewerOf(plan, RUNNERS[plan.use[worker]?.runner]?.line ? worker : plan.default, runners);
  const agent = plan.use[chosen];
  if (!agent) return null;
  return { name: chosen, runner: agent.runner, model: agent.model ?? null, effort: agent.effort ?? null, argv: argvOf(agent) };
}

/**
 * The spec the coordinator orders, from an item, the run nextRun asked for, the project and the
 * numbers reserved for the item. `run.from` null: the integration head. `base` and `findings`
 * go beyond AttemptSpec: what a review compares against and what a fix must fix (asked of the
 * integrator in docs/work-build/c.md). 4.2.
 * `found`: what a fix is told, a review's findings included; `checks`: the task's named checks with
 * their commands. 4.2; runline-runners 3.1, 3.3. `runners`: those the fleet can place (placeableRunners), so a
 * review whose other runner has no account anywhere falls back (reviewerOf); none given, every runner.
 * @param {{ item: import('./types.js').Item, run: { run: import('./types.js').AttemptKind, n: number, from: string | null, base?: string | null, findings?: string[], found?: import('./types.js').Found }, project: import('../project.js').ProjectSnapshot, numbers: AttemptSpec['numbers'], account: string | null, runners?: ReadonlySet<import('./types.js').RunnerName> }} input
 * @returns {AttemptSpec & { base: string | null, findings: string[] }}
 */
export function specOf({ item, run, project, numbers, account, runners }) {
  const { work } = project;
  const id = attemptId(item.id, run.n);
  return {
    id, kind: run.run, project: item.project, repo: project.remote, change: item.change, task: item.task, title: item.title,
    branch: run.run === 'review' ? null : attemptBranch(id),
    from: run.from ?? project.integrationHead,
    folders: [...item.folders], numbers: numbers.map((n) => ({ ...n })),
    rules: project.rules ?? '',
    tests: { full: work.tests.full, folders: { ...work.tests.folders } },
    command: work.agents.command ?? null,
    agent: agentOrder(agentsOf(work), item.agent, run.run, runners),
    timeLimitMs: work.agents.timeLimit.ms,
    removeEnv: [...work.guard.removeEnv], mergeEnv: [...work.guard.mergeEnv], blockHosts: [...work.guard.blockHosts], protect: [...work.guard.protect],
    account,
    base: run.base ?? null, findings: [...(run.findings ?? [])],
    checks: (item.checks ?? []).map((name) => ({ name, command: agentsOf(work).named[name] })),
    research: item.research ? researchPath(item.change, item.task) : null,
    found: run.run !== 'fix' ? null : run.found ? structuredClone(run.found) : { cause: 'review', findings: [...(run.findings ?? [])] },
  };
}
