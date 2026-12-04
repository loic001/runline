// The merger of one project (part D, task 5.1), a worker of the coordinator process: in the
// coordinator's clone, merge the next finished attempt into the integration branch, run the full
// suite and a review agent, push only when both pass; on red, undo, push nothing, fail the
// attempt with the output.
//
// `step(now)` never waits for a merge: the merge, its suite and its review run as one job, one at
// a time per project, while the coordinator goes on placing and syncing. The job writes no state;
// a later step applies its result, once. The phase is the `merging` row: a merger that finds one
// with no job of its own (a crash) records it merged if the remote has it, or runs it again.
//
// With `merge.batch` above 1 a job holds up to that many finished attempts: each is its own merge
// commit, one full suite runs on the top one, every member's review runs on that same tree, and
// one push lands the chain. A batch that is red fails no one: its rows go, and the merger takes
// one attempt at a time until one is green, so the culprit gets its own red.

import { exec } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { git as realGit } from './git.js';
import { redact } from '../redact.js';
import { SECRET_SHAPES } from './core/secret.js';
import { nextMerges, refusals } from './core/merge-order.js';
import { unionOfTicks } from './core/tick-merge.js';
import { parseAttemptId } from './core/types.js';
import { agentsOf, mergeOf } from './core/work-file.js';
import { evidenceOf, readTrailers, trailersOf } from './core/evidence.js';
import { checkEnv, isTasksFile, tasksChanges } from './core/attempts.js';
import { suiteEnvId } from './attempt.js';

/** The subject of the merge commit of one attempt. The rebuild of a lost state reads it back. */
export const mergeSubject = (item, attempt) => `Merge ${item} (${attempt})`;

/** `{ item, attempt }` from the subject of a merge commit the merger wrote, or null. */
export function parseMergeSubject(subject) {
  const [, item, attempt] = /^Merge (\S+) \((\S+)\)$/.exec(subject) ?? [];
  return item && parseAttemptId(attempt)?.item === item ? { item, attempt } : null;
}

/**
 * @typedef {object} MergerDeps
 * @property {import('./core/types.js').Clock} clock
 * @property {import('./core/types.js').State} state
 * @property {string} project
 * @property {string} folder     the coordinator's clone of the project
 * @property {typeof import('./git.js').git} [git]
 * @property {(spec: import('./core/types.js').AttemptSpec, cwd: string, signal: AbortSignal) => Promise<{ findings: string[] }>} review  runs a review agent here (part C's runner, used locally); the signal says the merge was given up
 * @property {(command: string, cwd: string, env: Record<string, string> | undefined, signal: AbortSignal) => Promise<{ code: number, output: string }>} [shell]  runs the full suite; default: `sh -c`
 * @property {Record<string, string>} [env]  the coordinator's environment, read only for PATH, LANG and the names `guard.mergeEnv` lists (`checkEnv`); default: this process's
 * @property {string} [checks]   where the suite and the review run, outside the coordinator's root; default: a folder of the system's temporary folder named by a hash of `folder`
 * @property {typeof import('./core/attempts.js').nextRun} [nextRun]   part C; default: the real one
 * @property {typeof import('./core/attempts.js').specOf} [specOf]     part C; default: the real one
 * @property {(line: string) => void} [say]  what the merger did that a person reads in the coordinator's log
 * @property {(why: string) => void} [onEnd]  told when a merge job ends, so the loop steps now rather than at its next period
 * @property {() => Promise<{ work: any, items: import('./core/types.js').Item[], project: any }>} [read]  the project at this tick: its work file value, its open items, its snapshot; default: readProject then buildQueue (part A)
 */

const SHAPES = SECRET_SHAPES.map((source) => new RegExp(source, 'u'));
const IDENTITY = { GIT_AUTHOR_NAME: 'runline', GIT_AUTHOR_EMAIL: 'runline@localhost', GIT_COMMITTER_NAME: 'runline', GIT_COMMITTER_EMAIL: 'runline@localhost' };
const OUTPUT_KEEP = 4000;
const SUITE_LIMIT_MS = 30 * 60_000;
const LIVE = new Set(['ordered', 'running']);

/** The last words of an output, with nothing of a secret in it. */
const shortOutput = (text) => redact(String(text).slice(-OUTPUT_KEEP));

/** The id of the merge review of one attempt: never an attempt's (`a<n>`), the same each time it is asked. */
export const mergeReviewId = (attempt) => {
  const { item, n } = parseAttemptId(attempt);
  return `${item}/m${n}`;
};

/** The folder where the code of one clone's merges runs: under the system's temporary folder, named by a hash, never under the clone. */
export const checksFolder = (folder) => join(tmpdir(), `runline-check-${createHash('sha256').update(resolve(folder)).digest('hex').slice(0, 16)}`);

/** Whether `path` lies outside `folder`: never in it nor under it. */
export const outside = (path, folder) => {
  const way = relative(resolve(folder), resolve(path));
  return way === '..' || way.startsWith(`..${sep}`) || isAbsolute(way);
};

/** Thrown inside a job the merger was told to give up: nothing more is done or written. */
class Halted extends Error {}

function runShell(command, cwd, env, signal) {
  return new Promise((resolve) => {
    exec(command, { cwd, env, signal, timeout: SUITE_LIMIT_MS, maxBuffer: 16 * 1024 * 1024, windowsHide: true }, (error, out, err) => {
      resolve({ code: error ? (typeof error.code === 'number' ? error.code : 1) : 0, output: `${out}${err}` });
    });
  });
}

async function defaultRead(folder) {
  const [{ readProject }, { buildQueue }] = await Promise.all([import('./project.js'), import('./core/queue.js')]);
  const project = await readProject(folder);
  if (!project.work) throw new Error(`the work file of ${folder} is refused: no merge`);
  return { work: project.work, items: buildQueue({ work: project.work, tasks: project.tasks, active: [] }).items, project };
}

/** The number a file name carries in a pattern like `NNNN_*.sql`, or null. */
function numberOf(pattern, file) {
  const at = pattern.search(/N{2,}/);
  if (at < 0) return null;
  const width = pattern.slice(at).match(/^N+/)[0].length;
  const part = (text) => text.split('*').map((piece) => piece.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  const shape = new RegExp(`^${part(pattern.slice(0, at))}([0-9]{${width}})${part(pattern.slice(at + width))}$`, 'u');
  const got = shape.exec(file);
  return got ? Number(got[1]) : null;
}

/**
 * @param {MergerDeps} deps
 * @returns {{ step: (now: number) => Promise<void>, idle: () => Promise<void>, halt: () => Promise<void> }}
 */
export function createMerger(deps) {
  const { state, project, folder } = deps;
  const checks = deps.checks ?? checksFolder(folder);
  if (!outside(checks, folder)) throw new Error(`${checks}: the merge checks must run outside the clone ${folder}`);
  const run = deps.git ?? realGit;
  const shell = deps.shell ?? runShell;
  /** The merge under way in this process: `{ attempts, done, result, stop }`, its members' attempt ids in merge order, or null. */
  let job = null;
  let halted = false;
  /** Set by a red batch of more than one: the merges go one at a time until one is green, so the culprit gets its own red. Kept in memory only. */
  let alone = false;
  const g = async (...args) => {
    if (job?.stop.signal.aborted) throw new Halted();
    return run(folder, args, { env: IDENTITY });
  };
  const must = async (...args) => {
    const got = await g(...args);
    if (got.code !== 0) throw new Error(`git ${args[0]} failed: ${got.err.trim() || got.out.trim()}`);
    return got.out.trim();
  };
  const lines = (text) => text.split('\n').filter(Boolean);

  const attemptsOf = (item) => state.list('attempts', (a) => a.item === item);
  const mergeRows = () => state.list('merges', (m) => m.project === project);

  /** The clone as origin has it: no half merge, no stray file. */
  async function clean(integration) {
    await g('merge', '--abort');
    await must('checkout', '-q', '-f', '-B', 'runline-merge', `origin/${integration}`);
    await must('reset', '-q', '--hard', `origin/${integration}`);
    await must('clean', '-fdq');
  }

  const has = async (commit) => (await g('cat-file', '-e', `${commit}^{commit}`)).code === 0;
  const isAncestor = async (commit, ref) => (await g('merge-base', '--is-ancestor', commit, ref)).code === 0;

  /** The merge commit on the integration branch whose second parent is the attempt's head. */
  async function mergeCommitOf(integration, head) {
    const rows = lines((await g('log', '--first-parent', '--format=%H %P', `origin/${integration}`)).out);
    const found = rows.map((row) => row.split(' ')).find(([, , second]) => second === head);
    return found ? found[0] : null;
  }

  /**
   * Merges left `merging` with no job here (the process that ran them died). Each the remote has
   * is recorded merged. Of the others, one is run again from the start when its attempt may still
   * merge; several (a batch) are dropped from the rows, so the next step picks them again.
   */
  async function recover(rows, context, now) {
    const { integration } = context;
    await clean(integration);
    const again = [];
    for (const row of rows) {
      const attempt = state.get('attempts', row.attempt);
      const head = attempt?.life.state === 'done' ? attempt.life.head : null;
      const commit = head ? await mergeCommitOf(integration, head) : null;
      if (commit) {
        const evidence = readTrailers(await must('log', '-1', '--format=%B', commit), commit);
        state.put('merges', { ...row, life: { state: 'merged', startedAt: row.life.startedAt, at: now, commit, ...(evidence.length && { evidence }) } });
        continue;
      }
      const item = context.items.find((one) => one.id === row.item);
      if (!item || !head || !(await has(head))) state.remove('merges', row.attempt);
      else again.push({ item, attempt, head });
    }
    if (again.length === 1) return start(again, context);
    for (const { attempt } of again) state.remove('merges', attempt.id);
    return undefined;
  }

  /** Every file the branch changes, a rename as its two names: a protected file moved away is changed. */
  const touchedBy = async (integration, head) => lines((await g('-c', 'core.quotePath=false', 'diff', '--name-only', '--no-renames', `origin/${integration}...${head}`)).out);

  /**
   * The files whose added lines have the shape of a secret. A file's header runs from its
   * `diff --git` line to its first `@@`; after it, every line is content, whatever it begins
   * with, until the next file. No content line begins with `diff --git`: each begins with
   * `+`, `-`, a space or `\`.
   */
  async function secretsIn(integration, head) {
    const found = new Set();
    let file = null;
    let inHeader = false;
    for (const line of (await g('-c', 'core.quotePath=false', 'diff', '-U0', '--no-color', '--no-renames', `origin/${integration}...${head}`)).out.split('\n')) {
      if (line.startsWith('diff --git ')) [file, inHeader] = [null, true];
      else if (inHeader && line.startsWith('+++ ')) file = line.startsWith('+++ b/') ? line.slice(6) : null;
      else if (inHeader && line.startsWith('@@')) inHeader = false;
      else if (!inHeader && file && line.startsWith('+') && SHAPES.some((shape) => shape.test(line))) found.add(file);
    }
    return [...found];
  }

  /** A file as a commit holds it, or null. */
  const fileAt = async (commit, path) => {
    const got = await g('show', `${commit}:${path}`);
    return got.code === 0 ? got.out : null;
  };

  /** What the branch did to the task lists since it left the integration branch (`tasksChanges`). */
  async function tasksIn(integration, head, item, changed) {
    const base = await must('merge-base', `origin/${integration}`, head);
    const files = [];
    for (const path of changed.filter(isTasksFile)) files.push({ path, before: await fileAt(base, path), after: await fileAt(head, path) });
    return tasksChanges({ change: item.change, task: item.task, files });
  }

  /** For each numbered file the branch adds: who else holds its number. */
  async function numbersIn(work, integration, head, item) {
    const out = [];
    const added = lines((await g('-c', 'core.quotePath=false', 'diff', '--name-only', '--no-renames', '--diff-filter=A', `origin/${integration}...${head}`)).out);
    for (const [resource, { folder: where, name }] of Object.entries(work.numbered ?? {})) {
      const prefix = `${where.replace(/\/+$/, '')}/`;
      for (const file of added.filter((f) => f.startsWith(prefix) && !f.slice(prefix.length).includes('/'))) {
        const number = numberOf(name, file.slice(prefix.length));
        if (number === null) continue;
        const reserved = state.list('reservations', (r) => r.project === project && r.resource === resource && r.number === number && r.state !== 'released' && r.item !== item.id)[0];
        let usedBy = reserved ? reserved.item : null;
        if (!usedBy) {
          const present = lines((await g('ls-tree', '--name-only', `origin/${integration}`, prefix)).out);
          if (present.some((other) => numberOf(name, other.slice(prefix.length)) === number)) usedBy = 'the integration branch';
        }
        out.push({ resource, number, usedBy });
      }
    }
    return out;
  }

  /** The protected branches that already hold the attempt's head: pushed there by the attempt. */
  async function pushedTo(attempt, integration, head) {
    const out = [];
    if (attempt.branch && new Set(['main', 'dev', integration]).has(attempt.branch)) out.push(attempt.branch);
    for (const name of new Set(['main', 'dev', integration])) {
      if ((await g('rev-parse', '-q', '--verify', `origin/${name}`)).code === 0 && (await isAncestor(head, `origin/${name}`))) out.push(name);
    }
    return out;
  }

  /**
   * A red merge, or one stopped on a conflict: undone, and its attempt failed keeping the head the
   * merge took, so the fix loop can start a fix there (runline-runners 3.1, 3.4).
   */
  function fail(attempt, row, at, output, conflict = null, evidence = []) {
    const text = shortOutput(output);
    const reason = conflict ? { kind: 'conflict', onto: conflict.onto, files: conflict.files } : { kind: 'red-merge', output: text };
    state.transaction(() => {
      state.put('merges', { ...row, life: { state: 'red', startedAt: row.life.startedAt, at, output: text, ...(evidence.length && { evidence }) } });
      state.put('attempts', { ...attempt, life: { state: 'failed', endedAt: at, reason, head: attempt.life.head } });
    });
  }

  /**
   * A refused merge stops the item for a person, and fails the attempt: it can never merge, so
   * after a retry the policy asks for a new work attempt instead of this one's merge again.
   */
  function refuse(attempt, row, now, found) {
    const [first] = found;
    const rules = found.map(({ rule, file }) => (file ? `${rule} ${file}` : rule)).join('; ');
    state.transaction(() => {
      state.put('merges', { ...row, life: { state: 'refused', at: now, rule: first.rule, file: first.file } });
      if (attempt.life.state === 'done') state.put('attempts', { ...attempt, life: { state: 'failed', endedAt: now, reason: { kind: 'refused-merge', output: rules } } });
      state.put('controls', { item: attempt.item, kind: 'stop', reason: `merge refused: ${rules}`, by: 'merger', at: now, afterAttempt: attempt.n });
    });
  }

  /** The refusals of a candidate: it is refused, as a refused merge is, and null; or else its `merging` row, not yet written. */
  async function admit(candidate, context, now) {
    const { work, integration } = context;
    const { item, attempt, head } = candidate;
    const row = { project, item: item.id, attempt: attempt.id };
    // a review reads the attempt's head and makes no branch: only a newer work or fix supersedes it
    const live = attempt.life.state === 'done' && !attemptsOf(item.id).some((other) => other.n > attempt.n && other.kind !== 'review');
    const changed = await touchedBy(integration, head);
    const found = refusals({
      attempt, live, changed, protect: work.guard?.protect ?? [],
      numbers: await numbersIn(work, integration, head, item), secrets: await secretsIn(integration, head),
      tasks: await tasksIn(integration, head, item, changed),
      pushedTo: await pushedTo(attempt, integration, head), integration,
    });
    if (found.length) {
      refuse(attempt, row, now, found);
      return null;
    }
    return { ...row, life: { state: 'merging', startedAt: now } };
  }

  /** The job of these candidates, in the order they merge. */
  function start(members, context) {
    const stop = new AbortController();
    job = { attempts: members.map((member) => member.attempt.id), stop, result: null, done: null };
    const mine = job;
    // the copy of the merge holds the attempt's code: it goes when the job ends, whatever the end
    const checked = () => mergeJob(members, context, stop.signal).finally(() => rm(checks, { recursive: true, force: true }));
    mine.done = checked().then(
      // the end of the job is the end of the merge: the step that reads it comes up to a tick later
      (result) => { mine.result = { ...result, endedAt: deps.clock.now() }; },
      (error) => { mine.result = error instanceof Halted ? { kind: 'halted' } : { kind: 'lost', why: error.message }; },
    ).then(() => deps.onEnd?.('merge'));
  }

  /**
   * A repository of its own for the code of one merge, with no remote and no path to the
   * coordinator: the merge commit and the attempts' heads pushed into it from the clone, the
   * merge checked out. Beside it, an empty HOME and TMPDIR. Gives the tree checked out.
   */
  async function checkout(commit, heads) {
    const tree = join(checks, 'tree');
    await rm(checks, { recursive: true, force: true });
    for (const dir of [tree, join(checks, 'home'), join(checks, 'tmp')]) await mkdir(dir, { recursive: true, mode: 0o700 });
    const inTree = async (...args) => {
      const got = await run(tree, args, { env: { ...IDENTITY, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' } });
      if (got.code !== 0) throw new Error(`git ${args[0]} in the check folder failed: ${got.err.trim()}`);
      return got.out.trim();
    };
    await inTree('init', '-q');
    await must('push', '-q', tree, `${commit}:refs/heads/runline-check`, ...heads.map((head, i) => `${head}:refs/heads/runline-head${i ? `-${i + 1}` : ''}`));
    await inTree('checkout', '-q', 'runline-check');
    return inTree('rev-parse', 'HEAD^{tree}');
  }

  /** The heads of the remote that only the coordinator moves: the integration branch and each `env/<stage>`. */
  async function guardedHeads(integration) {
    const got = await g('ls-remote', 'origin', 'refs/heads/*');
    if (got.code !== 0) throw new Error(`git ls-remote failed: ${got.err.trim()}`);
    const heads = new Map();
    for (const [commit, ref] of lines(got.out).map((line) => line.split('\t'))) {
      const name = ref.replace(/^refs\/heads\//, '');
      if (name === integration || name.startsWith('env/')) heads.set(name, commit);
    }
    return heads;
  }

  /** The guarded heads that moved since `before`, except a stage branch moved to a commit the stage runner deployed or rolled back to. */
  function movedHeads(before, after) {
    const ran = (stage, commit) => state.list('stageRuns', (r) => r.project === project && r.stage === stage && (r.commit === commit || r.life.to === commit)).length > 0;
    return [...new Set([...before.keys(), ...after.keys()])].filter((name) => {
      if (before.get(name) === after.get(name)) return false;
      return !(name.startsWith('env/') && after.has(name) && ran(name.slice(4), after.get(name)));
    }).toSorted();
  }

  /**
   * The merge itself: merge each member in the clone, one `--no-ff` commit each, then the full
   * suite and the review of every member on a copy of the top commit in the check folder, with an
   * environment built from nothing; then the remote's guarded heads read again, and the push from
   * the clone of the very commit whose tree was tested. A member after the first that does not
   * merge is left out (`dropped`): it is not failed, it is picked again. Gives what happened and
   * writes no state: `merged` with each member's commit, `red` with the output, `moved` when a
   * guarded head moved while the attempts' code ran, `raced` when the push was refused. Each
   * result but `merged` names the members it is about (`kept`), the ones left out are `dropped`.
   */
  async function mergeJob(members, context, signal) {
    const { work, integration } = context;
    await clean(integration);
    const onto = await must('rev-parse', 'HEAD');
    const kept = []; // { member, subject, commit }, in merge order
    const dropped = [];
    for (const member of members) {
      const subject = mergeSubject(member.item.id, member.attempt.id);
      const base = await must('rev-parse', 'HEAD');
      const merged = await g('-c', 'merge.conflictStyle=diff3', 'merge', '--no-ff', '--no-edit', '-m', subject, member.head);
      const clash = merged.code !== 0 && !(await ticksOnly(subject));
      const commit = clash ? base : await must('rev-parse', 'HEAD');
      if (kept.length && (clash || commit === base)) {
        // beside the others it does not merge (or is in them already): out of this batch, back in the queue
        if (clash) await g('merge', '--abort');
        await must('reset', '-q', '--hard', base);
        await must('clean', '-fdq');
        dropped.push(member.attempt.id);
      } else if (clash) {
        const files = lines((await g('-c', 'core.quotePath=false', 'diff', '--name-only', '--diff-filter=U')).out);
        await clean(integration);
        const output = `the branch does not merge into ${integration}:\n${merged.out}${merged.err}`;
        const others = members.slice(1).map((one) => one.attempt.id);
        return { kind: 'red', kept: [member.attempt.id], dropped: others, output, ...(files.length && { conflict: { onto, files } }) };
      } else kept.push({ member, subject, commit });
    }
    const names = { kept: kept.map(({ member }) => member.attempt.id), dropped };
    const { commit } = kept.at(-1);
    const top = kept.at(-1).member;
    const before = await guardedHeads(integration);
    const tested = await checkout(commit, kept.map(({ member }) => member.head));
    const tree = join(checks, 'tree');
    const env = checkEnv(deps.env ?? process.env, { keep: work.guard?.mergeEnv ?? [], remove: work.guard?.removeEnv ?? [], home: join(checks, 'home'), tmp: join(checks, 'tmp'), attempt: top.attempt.id });
    // the same command already passed on this very tree, in this very environment, in the runner's own run after the agent ended: it would say the same
    const envId = suiteEnvId(env);
    const proven = kept.length === 1 && (top.attempt.life.tested ?? []).some((one) => one.tree === tested && one.command === work.tests.full && one.env === envId);
    let suite = { code: 0, output: '' };
    const ran = []; // the merge's own evidence: its full suite, when it ran (runline-runners 5.1)
    if (proven) {
      deps.say?.(`${top.item.id}: the full suite (${work.tests.full}) is not run again: the attempt's own run passed on this tree ${tested.slice(0, 12)}, the tree of the merge`);
    } else {
      const startedAt = deps.clock.now();
      suite = await shell(work.tests.full, tree, env, signal);
      if (signal.aborted) throw new Halted();
      ran.push(evidenceOf({ command: work.tests.full, code: suite.code, ms: deps.clock.now() - startedAt, head: commit, tree: tested, output: redact(suite.output) }));
    }
    let findings = [];
    if (suite.code === 0) {
      const specOf = deps.specOf ?? (await import('./core/attempts.js')).specOf;
      // every member's review reads the one tree, at the same time
      const review = async ({ member: { item, attempt, head } }) => {
        try {
          const ordered = specOf({ item, run: { run: 'review', n: attempt.n, from: head }, project: context.project, numbers: [], account: null, runners: context.runners });
          // the merge review looks with the agent that reviewed the item, so it runs where that one could (reviewerOf's fallback);
          // an item with no review attempt (a script's) gets the reviewer the fleet can place
          const reviewed = attemptsOf(item.id).filter((a) => a.kind === 'review' && a.spec?.agent).sort((a, b) => a.n - b.n).at(-1);
          const spec = reviewed ? { ...ordered, agent: reviewed.spec.agent } : ordered;
          // the review clones the check folder's repository, never the project's remote
          return (await deps.review({ ...spec, id: mergeReviewId(attempt.id), repo: tree }, tree, signal, env)).findings;
        } catch (error) {
          return [`the merge review could not run: ${error.message}`];
        }
      };
      findings = (await Promise.all(kept.map(review))).flat();
      if (signal.aborted) throw new Halted();
    }
    const moved = movedHeads(before, await guardedHeads(integration));
    if (moved.length) {
      await clean(integration);
      return { kind: 'moved', heads: moved, ...names };
    }
    if (suite.code !== 0) {
      await clean(integration);
      return { kind: 'red', output: `the full suite failed (exit ${suite.code}):\n${suite.output}`, evidence: ran, ...names };
    }
    if (findings.length) {
      await clean(integration);
      return { kind: 'red', output: `the merge review has findings:\n${findings.join('\n')}`, evidence: ran, ...names };
    }
    if ((await must('rev-parse', 'HEAD')) !== commit || (await must('rev-parse', `${commit}^{tree}`)) !== tested) {
      await clean(integration);
      return { kind: 'lost', why: 'the clone moved while the merge was checked' };
    }
    // what proved each item, on the very commit pushed: its last attempt's records, then, on the top one, the merge's (5.2)
    let below = onto;
    const chain = [];
    for (const [i, { member, subject, commit: made }] of kept.entries()) {
      const evidence = [...(member.attempt.life.evidence ?? []), ...(i === kept.length - 1 ? ran : [])];
      const [first] = (await must('log', '-1', '--format=%P', made)).split(' ');
      const rewritten = evidence.length || (i > 0 && first !== below); // an earlier commit changed: this one follows it
      const pushedCommit = rewritten ? await withTrailers(made, below, evidence.length ? `${subject}\n\n${trailersOf(evidence).join('\n')}\n` : subject) : made;
      chain.push({ member, evidence, commit: pushedCommit });
      below = pushedCommit;
    }
    if ((await must('rev-parse', `${below}^{tree}`)) !== tested) {
      await clean(integration);
      return { kind: 'lost', why: 'the trailers changed the tree that was tested' };
    }
    const pushed = await g('push', 'origin', `${below}:refs/heads/${integration}`);
    if (pushed.code !== 0) {
      await clean(integration);
      return { kind: 'raced', ...names };
    }
    const merged = chain.map(({ member, evidence, commit: made }, i) => {
      const last = i === chain.length - 1;
      const own = last ? evidence.map((one, at) => (at >= evidence.length - ran.length ? { ...one, head: made } : one)) : evidence;
      return { attempt: member.attempt.id, commit: made, ...(last && proven && { suite: { skipped: work.tests.full, tree: tested, by: member.attempt.id } }), ...(own.length && { evidence: own }) };
    });
    return { kind: 'merged', merged, dropped };
  }

  /** The merge commit again with this message: the same tree, its first parent `first` and its other parents, so the tree tested is the tree pushed. */
  async function withTrailers(commit, first, message) {
    const [, ...rest] = (await must('log', '-1', '--format=%P', commit)).split(' ');
    const parents = [first, ...rest].flatMap((parent) => ['-p', parent]);
    return must('commit-tree', await must('rev-parse', `${commit}^{tree}`), ...parents, '-m', message.trimEnd());
  }

  /**
   * A merge stopped by conflicts that are only ticks in tasks.md files: each is written as the
   * union of its ticks and the merge is committed. Any other conflict: false, nothing resolved.
   */
  async function ticksOnly(subject) {
    const conflicted = lines((await g('diff', '--name-only', '--diff-filter=U')).out);
    if (!conflicted.length || !conflicted.every(isTasksFile)) return false;
    const resolved = [];
    for (const file of conflicted) {
      const text = unionOfTicks(await readFile(join(folder, file), 'utf8'));
      if (text === null) return false;
      resolved.push([file, text]);
    }
    for (const [file, text] of resolved) await writeFile(join(folder, file), text);
    await must('add', '--', ...conflicted);
    return (await g('commit', '-q', '--no-verify', '-m', subject)).code === 0;
  }

  /**
   * A guarded head of the remote moved while the attempt's code ran: the merge is refused, the
   * attempt failed, the item stopped, and the project paused by the merger, which merges nothing
   * more for it until a person resumes it (`runline work ctl resume --project`).
   */
  function alarm(attempt, row, at, heads) {
    const why = `the remote's ${heads.join(', ')} moved while the merge suite and review of ${attempt.id} ran: nothing of it is merged, and nothing more is merged or placed for ${project} until a person looks and resumes it`;
    state.transaction(() => {
      state.put('merges', { ...row, life: { state: 'refused', at, rule: 'remote-moved', file: heads.join(', ') } });
      if (attempt.life.state === 'done') state.put('attempts', { ...attempt, life: { state: 'failed', endedAt: at, reason: { kind: 'refused-merge', output: `remote-moved ${heads.join(', ')}` } } });
      state.put('controls', { item: attempt.item, kind: 'stop', reason: `merge refused: ${why}`, by: 'merger', at, afterAttempt: attempt.n });
      state.put('meta', { name: `paused:${project}`, paused: true, by: 'merger', at, why });
    });
  }

  /** A finished job's result, written once, to each member whose row still says merging. */
  function apply(done) {
    const { result } = done;
    // halted or lost: the rows stay merging, and the next step finds them as after a crash
    if (result.kind === 'halted' || result.kind === 'lost') return;
    const merging = (id) => state.get('merges', id)?.life.state === 'merging';
    // a member left out of the batch is not failed: its row goes and it is picked again
    for (const id of (result.dropped ?? []).filter(merging)) state.remove('merges', id);
    if (result.kind === 'merged') {
      alone = false;
      // the release reads merges in the order of `at` (the newest is the one that holds the others): one millisecond apart in the order of the branch, the top one at the end of the job
      for (const [i, one] of result.merged.entries()) {
        if (!merging(one.attempt)) continue;
        const row = state.get('merges', one.attempt);
        state.put('merges', { ...row, life: { state: 'merged', startedAt: row.life.startedAt, at: result.endedAt - (result.merged.length - 1 - i), commit: one.commit, ...(one.suite && { suite: one.suite }), ...(one.evidence && { evidence: one.evidence }) } });
      }
      return;
    }
    // a red batch of more than one fails no one: the next merges go one at a time, so the culprit gets its own red
    if (result.kind === 'red' && result.kept.length > 1) {
      alone = true;
      deps.say?.(`the merge of ${result.kept.join(', ')} is red: each of them merges alone from here, until one is green`);
      for (const id of result.kept.filter(merging)) state.remove('merges', id);
      return;
    }
    for (const id of result.kept.filter(merging)) {
      const row = state.get('merges', id);
      const attempt = state.get('attempts', id);
      if (result.kind === 'moved' && attempt) alarm(attempt, row, result.endedAt, result.heads);
      else if (result.kind === 'red' && attempt) fail(attempt, row, result.endedAt, result.output, result.conflict, result.evidence);
      else state.remove('merges', id); // raced, or red with no attempt
    }
  }

  async function step(now) {
    if (halted) return;
    if (job?.result) {
      const done = job;
      job = null;
      apply(done);
      const ids = done.attempts.join(', ');
      if (done.result.kind === 'moved') throw new Error(`ALARM ${project}: the remote's ${done.result.heads.join(', ')} moved while the merge of ${ids} was checked; the project is paused`);
      if (done.result.kind === 'lost') throw new Error(`the merge of ${ids} stopped, it runs again: ${done.result.why}`);
      // the result is written: the next merge starts now, on the branch as the remote has it after this one
    }
    if (job) return; // one merge at a time: the one under way goes on
    if (state.get('meta', `paused:${project}`)?.by === 'merger') return; // an alarm stands: a person resumes the project
    const context = await (deps.read ?? (() => defaultRead(folder)))();
    const integration = context.work.integration;
    const fetched = await g('fetch', '--prune', '-q', 'origin', '+refs/heads/*:refs/remotes/origin/*');
    if (fetched.code !== 0) return;
    const full = { work: context.work, integration, project: context.project, items: context.items, runners: context.runners };
    const left = mergeRows().filter((m) => m.life.state === 'merging');
    if (left.length) return recover(left, full, now);

    const nextRun = deps.nextRun ?? (await import('./core/attempts.js')).nextRun;
    const attempts = state.list('attempts');
    const rows = mergeRows();
    const had = new Set(rows.map((m) => m.attempt));
    const ready = [];
    for (const item of context.items) {
      const mine = attempts.filter((a) => a.item === item.id);
      const verdict = nextRun({ attempts: mine, control: state.get('controls', item.id), allowed: context.work.agents.attempts, fixes: agentsOf(context.work).fixes });
      const attempt = verdict.kind === 'merge' ? mine.find((a) => a.id === verdict.attempt) : null;
      if (!attempt || had.has(attempt.id) || attempt.life.state !== 'done') continue;
      const head = attempt.life.head;
      if (!(await has(head))) continue; // not on the remote yet: next step
      ready.push({ item, attempt, head, touched: await touchedBy(integration, head) });
    }
    const running = context.items.filter((item) => attempts.some((a) => a.item === item.id && LIVE.has(a.life.state)));
    const picks = nextMerges({ project, merges: rows, ready, running }, alone ? 1 : mergeOf(context.work).batch);
    // each pick is refused or kept on its own: a refused one is left out, the others go on
    const members = [];
    const merging = [];
    for (const pick of picks) {
      const candidate = ready.find((r) => r.attempt.id === pick.attempt);
      const row = await admit(candidate, full, now);
      if (row) {
        members.push(candidate);
        merging.push(row);
      }
    }
    if (!members.length) return undefined;
    state.transaction(() => { for (const row of merging) state.put('merges', row); });
    return start(members, full);
  }

  return {
    step,
    /** Resolves when the merge under way, if any, has ended (its result is applied by the next step). */
    idle: async () => {
      await job?.done;
    },
    /** Gives up the merge under way, as a process that dies would: it pushes and writes nothing more. A later merger runs it again. */
    halt: async () => {
      halted = true;
      job?.stop.abort();
      await job?.done;
    },
  };
}
