// The merger of one project (part D, task 5.1), a worker of the coordinator process: in the
// coordinator's clone, merge the next finished attempt into the integration branch, run the full
// suite and a review agent, push only when both pass; on red, undo, push nothing, fail the
// attempt with the output. A step after a crash finds a half merge by its state row and the
// clone, and undoes it before anything else.

import { exec } from 'node:child_process';
import { git as realGit } from './git.js';
import { redact } from '../redact.js';
import { SECRET_SHAPES } from './core/secret.js';
import { nextMerge, refusals } from './core/merge-order.js';
import { parseAttemptId } from './core/types.js';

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
 * @property {(spec: import('./core/types.js').AttemptSpec, cwd: string) => Promise<{ findings: string[] }>} review  runs a review agent here (part C's runner, used locally)
 * @property {(command: string, cwd: string) => Promise<{ code: number, output: string }>} [shell]  runs the full suite; default: `sh -c`
 * @property {typeof import('./core/attempts.js').nextRun} [nextRun]   part C; default: the real one
 * @property {typeof import('./core/attempts.js').specOf} [specOf]     part C; default: the real one
 * @property {() => Promise<{ work: any, items: import('./core/types.js').Item[], project: any }>} [read]  the project at this tick: its work file value, its open items, its snapshot; default: readProject then buildQueue (part A)
 */

const SHAPES = SECRET_SHAPES.map((source) => new RegExp(source, 'u'));
const IDENTITY = { GIT_AUTHOR_NAME: 'runline', GIT_AUTHOR_EMAIL: 'runline@localhost', GIT_COMMITTER_NAME: 'runline', GIT_COMMITTER_EMAIL: 'runline@localhost' };
const OUTPUT_KEEP = 4000;
const SUITE_LIMIT_MS = 30 * 60_000;
const LIVE = new Set(['ordered', 'running']);

/** The last words of an output, with nothing of a secret in it. */
const shortOutput = (text) => redact(String(text).slice(-OUTPUT_KEEP));

function runShell(command, cwd) {
  return new Promise((resolve) => {
    exec(command, { cwd, timeout: SUITE_LIMIT_MS, maxBuffer: 16 * 1024 * 1024, windowsHide: true }, (error, out, err) => {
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
 * @returns {{ step: (now: number) => Promise<void> }}
 */
export function createMerger(deps) {
  const { state, project, folder, clock } = deps;
  const run = deps.git ?? realGit;
  const shell = deps.shell ?? runShell;
  const g = (...args) => run(folder, args, { env: IDENTITY });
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

  /** A merge left `merging` by a crash: pushed or not, told by the remote. */
  async function recover(row, integration, now) {
    const attempt = state.get('attempts', row.attempt);
    const head = attempt?.life.state === 'done' ? attempt.life.head : null;
    const commit = head ? await mergeCommitOf(integration, head) : null;
    if (commit) {
      state.put('merges', { ...row, life: { state: 'merged', at: now, commit } });
    } else {
      state.remove('merges', row.attempt);
    }
    await clean(integration);
  }

  const touchedBy = async (integration, head) => lines((await g('diff', '--name-only', `origin/${integration}...${head}`)).out);

  /** The files whose added lines have the shape of a secret. */
  async function secretsIn(integration, head) {
    const found = new Set();
    let file = null;
    for (const line of (await g('diff', '-U0', '--no-color', `origin/${integration}...${head}`)).out.split('\n')) {
      if (line.startsWith('+++ ')) file = line.startsWith('+++ b/') ? line.slice(6) : null;
      else if (file && line.startsWith('+') && SHAPES.some((shape) => shape.test(line))) found.add(file);
    }
    return [...found];
  }

  /** For each numbered file the branch adds: who else holds its number. */
  async function numbersIn(work, integration, head, item) {
    const out = [];
    const added = lines((await g('diff', '--name-only', '--diff-filter=A', `origin/${integration}...${head}`)).out);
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

  function fail(attempt, row, startedAt, now, output) {
    const text = shortOutput(output);
    state.transaction(() => {
      state.put('merges', { ...row, life: { state: 'red', startedAt, at: now, output: text } });
      state.put('attempts', { ...attempt, life: { state: 'failed', endedAt: now, reason: { kind: 'red-merge', output: text } } });
    });
  }

  function refuse(attempt, row, now, found) {
    const [first] = found;
    state.transaction(() => {
      state.put('merges', { ...row, life: { state: 'refused', at: now, rule: first.rule, file: first.file } });
      const reason = `merge refused: ${found.map(({ rule, file }) => (file ? `${rule} ${file}` : rule)).join('; ')}`;
      state.put('controls', { item: attempt.item, kind: 'stop', reason, by: 'merger', at: now, afterAttempt: attempt.n });
    });
  }

  async function merge(candidate, context, now) {
    const { work, integration } = context;
    const { item, attempt, head } = candidate;
    const row = { project, item: item.id, attempt: attempt.id };
    const fresh = attemptsOf(item.id);
    // a review reads the attempt's head and makes no branch: only a newer work or fix supersedes it
    const live = attempt.life.state === 'done' && !fresh.some((other) => other.n > attempt.n && other.kind !== 'review');
    const found = refusals({
      attempt, live, changed: await touchedBy(integration, head), protect: work.guard?.protect ?? [],
      numbers: await numbersIn(work, integration, head, item), secrets: await secretsIn(integration, head),
      pushedTo: await pushedTo(attempt, integration, head), integration,
    });
    if (found.length) return refuse(attempt, row, now, found);

    state.put('merges', { ...row, life: { state: 'merging', startedAt: now } });
    await clean(integration);
    const merged = await g('merge', '--no-ff', '--no-edit', '-m', mergeSubject(item.id, attempt.id), head);
    if (merged.code !== 0) {
      await clean(integration);
      return fail(attempt, row, now, clock.now(), `the branch does not merge into ${integration}:\n${merged.out}${merged.err}`);
    }
    const suite = await shell(work.tests.full, folder);
    if (suite.code !== 0) {
      await clean(integration);
      return fail(attempt, row, now, clock.now(), `the full suite failed (exit ${suite.code}):\n${suite.output}`);
    }
    let findings;
    try {
      const specOf = deps.specOf ?? (await import('./core/attempts.js')).specOf;
      const spec = specOf({ item, run: { run: 'review', n: Math.max(0, ...fresh.map((a) => a.n)) + 1, from: head }, project: context.project, numbers: [], account: null });
      ({ findings } = await deps.review(spec, folder));
    } catch (error) {
      findings = [`the merge review could not run: ${error.message}`];
    }
    if (findings.length) {
      await clean(integration);
      return fail(attempt, row, now, clock.now(), `the merge review has findings:\n${findings.join('\n')}`);
    }
    const commit = await must('rev-parse', 'HEAD');
    const pushed = await g('push', 'origin', `${commit}:refs/heads/${integration}`);
    if (pushed.code !== 0) {
      // The remote moved while we tested: nothing is lost, the next step merges onto the new head.
      await clean(integration);
      state.remove('merges', attempt.id);
      return undefined;
    }
    state.put('merges', { ...row, life: { state: 'merged', startedAt: now, at: clock.now(), commit } });
    return undefined;
  }

  return {
    async step(now) {
      const context = await (deps.read ?? (() => defaultRead(folder)))();
      const integration = context.work.integration;
      const fetched = await g('fetch', '--prune', '-q', 'origin', '+refs/heads/*:refs/remotes/origin/*');
      if (fetched.code !== 0) return;
      for (const row of mergeRows().filter((m) => m.life.state === 'merging')) await recover(row, integration, now);

      const nextRun = deps.nextRun ?? (await import('./core/attempts.js')).nextRun;
      const attempts = state.list('attempts');
      const rows = mergeRows();
      const had = new Set(rows.map((m) => m.attempt));
      const ready = [];
      for (const item of context.items) {
        const mine = attempts.filter((a) => a.item === item.id);
        const verdict = nextRun({ attempts: mine, control: state.get('controls', item.id), allowed: context.work.agents.attempts });
        const attempt = verdict.kind === 'merge' ? mine.find((a) => a.id === verdict.attempt) : null;
        if (!attempt || had.has(attempt.id) || attempt.life.state !== 'done') continue;
        const head = attempt.life.head;
        if (!(await has(head))) continue; // not on the remote yet: next step
        ready.push({ item, attempt, head, touched: await touchedBy(integration, head) });
      }
      const running = context.items.filter((item) => attempts.some((a) => a.item === item.id && LIVE.has(a.life.state)));
      const next = nextMerge({ project, merges: rows, ready, running });
      if (!next) return;
      await merge({ ...ready.find((r) => r.attempt.id === next.attempt) }, { work: context.work, integration, project: context.project }, now);
    },
  };
}
