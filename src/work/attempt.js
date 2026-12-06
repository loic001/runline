// The attempt runner (part C, tasks 4.2, 4.3, 4.5, 4.7, 5b.6): on a machine, runs one agent for
// one AttemptSpec. A worktree of `spec.from` under the machine's folder, the instructions in a
// file, stdin closed, the environment without `removeEnv`, the time limit, the stream kept as the
// log. When the agent ends, the runner itself runs the owned tests and the project's checks and
// reads git: done only with a new commit, the task ticked in it, tests and checks green, the
// branch pushed. What the agent says is never proof.
//
// On disk, under `<folder>/.runline/attempts/<id with _ for />/`: `state.json` (the last report,
// whether the coordinator acked it, how much of the log it acked), `instructions.md`, `log`,
// `group` (the process group of the program it runs, written before the program starts, and
// the machine's boot time), and `tree/`, the worktree, removed when the attempt ends. A runner
// that starts again stops the process group of each attempt that was running: an agent left
// alive by a crash of the machine's process never runs on beside the next attempt. The clone each worktree comes from is
// `<folder>/<project>`. An id with a folder here is never started again.
import { execFile, spawn as nodeSpawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { accessSync, appendFileSync, constants, existsSync, mkdirSync, readFileSync, readdirSync, readlinkSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { uptime } from 'node:os';
import { join, resolve } from 'node:path';
import { git as nodeGit } from './git.js';
import { attemptEnv, checkEnv, findingsOf, instructions, isTasksFile, isTicked, ownedTests, protectedFiles, tasksChanges, verdict } from './core/attempts.js';
import { evidenceOf, researchProof } from './core/evidence.js';
import { AGENT_COMMAND_DEFAULT } from './core/work-file.js';
import { MAX_LOG_CHUNK } from './core/protocol.js';
import { DEFAULT_RUNNER, readLine } from './core/runners.js';
import { redact } from '../redact.js';
import { commitScript } from './kinds.js';

const PUSH_EVERY_MS = 30_000;
const KEEP_OUTPUT = 4_000; // characters of a red test's output kept in its reason
const KILL_GRACE_MS = 5_000;
const SHELL_NOT_FOUND = 127; // the exit code of sh for a program it cannot find: the tests did not run
const BOOT_SLACK_S = 120; // two readings of the boot time differ by less: more means the machine started again
/** Writes its own pid, the id of the process group it leads, to the file given, then becomes the program. */
const RECORD_GROUP = 'printf %s "$$" > "$1.tmp" && mv "$1.tmp" "$1" && shift && exec "$@"';
const bootTime = () => Math.round(Date.now() / 1000 - uptime());

/**
 * What the machine agent (part B) holds of the runner.
 * @typedef {object} Runner
 * @property {(spec: import('./core/types.js').AttemptSpec, env?: Record<string, string>) => void} start   the same id twice starts once; an id it ever started is never started again; one whose result was acked is reported requeued, lost. `env`, when given, is the attempt's environment instead of the runner's (the merge review on the coordinator)
 * @property {(id: string, why: import('./core/types.js').RequeueWhy) => void} stop  the agent is ended, the attempt reports requeued with that why
 * @property {() => import('./core/types.js').AttemptReport[]} report   every attempt not yet forgotten, its last state
 * @property {() => import('./core/types.js').UsageSample[]} usage      samples not yet forgotten
 * @property {() => import('./core/types.js').LogChunk[]} logs          log chunks not yet forgotten, 64 KB each at most
 * @property {(ack: import('./core/types.js').Orders['ack']) => void} forget  drop what the coordinator acked
 * @property {() => string[]} running   ids whose agent or checks still run
 */

/**
 * Names one environment a suite ran in, so the merge can tell its own from a machine's: the sha256
 * of its names and values, without HOME and TMPDIR, which are empty folders made for each run.
 * @param {Record<string, string>} env
 */
export function suiteEnvId(env) {
  const kept = Object.entries(env).filter(([name]) => name !== 'HOME' && name !== 'TMPDIR').toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return createHash('sha256').update(JSON.stringify(kept)).digest('hex');
}

/**
 * @typedef {object} RunnerDeps
 * @property {import('./core/types.js').Clock} clock
 * @property {string} folder        where worktrees, instructions and logs live on this machine
 * @property {Record<string, string>} env   this machine's environment; removeEnv is applied to a copy
 * @property {typeof import('node:child_process').spawn} [spawn]
 * @property {typeof import('./git.js').git} [git]
 * @property {number} [pushEveryMs]  how often a running attempt's new commits are pushed
 * @property {(why: string) => void} [onEnd]  told when an attempt has ended and its result is kept, so it is reported at once
 */

/**
 * @param {RunnerDeps} deps
 * @returns {Runner}
 */
export function createRunner({ clock, folder, env, spawn = nodeSpawn, git = nodeGit, pushEveryMs = PUSH_EVERY_MS, onEnd = () => {} }) {
  const top = join(folder, '.runline', 'attempts');
  const records = new Map();
  const clones = new Map(); // project -> the tail of its chain of clone and worktree steps
  let samples = [];

  const paths = (id) => {
    const dir = join(top, id.replaceAll('/', '_'));
    return { dir, state: join(dir, 'state.json'), file: join(dir, 'instructions.md'), log: join(dir, 'log'), tree: join(dir, 'tree'), group: join(dir, 'group') };
  };

  const save = (rec, report = rec.report) => {
    const { state } = paths(rec.id);
    writeFileSync(`${state}.tmp`, JSON.stringify({ id: rec.id, report, forgotten: rec.forgotten, logAcked: rec.logAt }), { mode: 0o600 });
    renameSync(`${state}.tmp`, state);
  };

  // What a crash left: each attempt folder is an id never run again; one that was running is lost.
  for (const name of existsSync(top) ? readdirSync(top) : []) {
    const id = name.replaceAll('_', '/');
    const { state, log } = paths(id);
    if (!existsSync(state)) {
      // made, then the process died before its state was written: a start cut short, never run again, said lost
      const rec = { id, report: { id, state: 'requeued', endedAt: clock.now(), why: 'lost' }, forgotten: false, active: false, logAt: 0, logText: '' };
      save(rec);
      records.set(id, rec);
      continue;
    }
    const kept = JSON.parse(readFileSync(state, 'utf8'));
    const logAt = kept.logAcked ?? 0;
    const rec = { id: kept.id, report: kept.report, forgotten: kept.forgotten, active: false, logAt, logText: existsSync(log) ? readFileSync(log, 'utf8').slice(logAt) : '' };
    if (rec.report.state === 'running') {
      stopLeftGroup(paths(rec.id).group);
      rec.report = { id: rec.id, state: 'requeued', endedAt: clock.now(), why: 'lost' };
      save(rec);
      const { tree } = paths(rec.id);
      if (existsSync(tree)) git(join(folder, rec.id.split('/')[0]), ['worktree', 'remove', '--force', tree]).catch(() => {});
    }
    records.set(rec.id, rec);
  }

  // ------------------------------------------------------------------ the log
  const note = (rec, text) => {
    const clean = redact(text);
    rec.logText += clean;
    appendFileSync(paths(rec.id).log, clean, { mode: 0o600 });
  };
  /** Whole lines go to the log redacted; `onLine` reads each line before. */
  const lines = (rec, stream, onLine = () => {}) => {
    let partial = '';
    stream.setEncoding('utf8');
    stream.on('data', (text) => {
      const parts = (partial + text).split('\n');
      partial = parts.pop();
      for (const line of parts) {
        onLine(line);
        note(rec, `${line}\n`);
      }
    });
    return () => {
      if (!partial) return;
      onLine(partial);
      note(rec, `${partial}\n`);
      partial = '';
    };
  };

  // ------------------------------------------------------------------ git
  const must = async (cwd, args, what) => {
    const got = await git(cwd, args);
    if (got.code !== 0) throw new Error(`${what}: ${got.err.trim() || got.out.trim()}`);
    return got.out.trim();
  };
  const inOrder = (project, work) => {
    const next = (clones.get(project) ?? Promise.resolve()).then(work, work);
    clones.set(project, next.catch(() => {}));
    return next;
  };

  async function checkout(rec) {
    const { spec } = rec;
    const clone = join(folder, spec.project);
    const { tree } = paths(rec.id);
    await inOrder(spec.project, async () => {
      if (!existsSync(join(clone, '.git'))) await must(folder, ['clone', '-q', '--no-checkout', spec.repo, clone], `git clone ${spec.repo}`);
      // a fix told a conflict merges the integration head it was told: it must be in the clone too
      const needed = [spec.from, ...(spec.found?.cause === 'conflict' ? [spec.found.onto] : [])];
      for (const commit of needed) {
        if ((await git(clone, ['cat-file', '-e', `${commit}^{commit}`])).code !== 0) await must(clone, ['fetch', '-q', 'origin'], 'git fetch');
      }
      await must(clone, ['worktree', 'prune'], 'git worktree prune');
      await must(clone, ['worktree', 'add', '-q', '--detach', tree, spec.from], `git worktree add ${spec.from}`);
    });
    if (spec.branch) await must(tree, ['checkout', '-q', '-B', spec.branch], `git checkout -B ${spec.branch}`);
  }

  const headOf = async (rec) => (await git(paths(rec.id).tree, ['rev-parse', 'HEAD'])).out.trim();

  /** Pushes the attempt's branch when its head moved; gives whether the head is on the remote. */
  async function push(rec) {
    const head = await headOf(rec);
    if (head === rec.spec.from || head === rec.pushed) return head === rec.pushed;
    const got = await git(paths(rec.id).tree, ['push', '-q', 'origin', `+HEAD:refs/heads/${rec.spec.branch}`]);
    if (got.code !== 0) {
      note(rec, `runline: push of ${rec.spec.branch} failed: ${got.err.trim()}\n`);
      return false;
    }
    rec.pushed = head;
    if (rec.active) rec.report = { ...rec.report, head };
    return true;
  }

  // ------------------------------------------------------------------ processes
  const kill = (child, signal) => {
    try {
      process.kill(-child.pid, signal);
    } catch {
      child.kill(signal);
    }
  };

  /** Runs one program with stdin closed, until it ends or the deadline or a stop; never throws. */
  async function runProgram(rec, args, { cwd, env: programEnv, deadline, onLine = () => {}, keep = false }) {
    let output = '';
    // what is kept goes into the report, which leaves the machine: redacted as the log is
    const kept = (line) => {
      if (keep) output = `${output}${redact(line)}\n`.slice(-KEEP_OUTPUT);
    };
    let child;
    const { group } = paths(rec.id);
    try {
      // the shell would say a missing program only by its exit code: say it as spawn does
      if (!findProgram(args[0], cwd, programEnv.PATH)) throw Object.assign(new Error(`spawn ${args[0]} ENOENT`), { code: 'ENOENT' });
      rmSync(`${group}.pid`, { force: true });
      writeFileSync(group, `0 ${bootTime()}`);
      // detached: the program leads a process group of its own, whose id the shell records before it becomes the program
      child = spawn('/bin/sh', ['-c', RECORD_GROUP, 'sh', `${group}.pid`, ...args], { cwd, env: programEnv, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    } catch (error) {
      return { code: null, timedOut: false, error };
    }
    const flushOut = lines(rec, child.stdout, (line) => (onLine(line), kept(line)));
    const flushErr = lines(rec, child.stderr, (line) => (onLine(line, 'stderr'), kept(line)));
    const ended = new Promise((resolve) => {
      child.once('error', (error) => resolve({ code: null, error }));
      child.once('close', (code, signal) => resolve({ code: code ?? (signal ? 128 : null) }));
    });
    const timer = new AbortController();
    const late = clock.sleep(Math.max(0, deadline - clock.now()), timer.signal).then(() => 'late');
    const first = await Promise.race([ended, late, rec.stopped]);
    timer.abort();
    let timedOut = false;
    if (first === 'late' || first === 'stop') {
      timedOut = first === 'late' && !rec.requeue;
      kill(child, 'SIGTERM');
      const grace = new AbortController();
      if ((await Promise.race([ended, clock.sleep(KILL_GRACE_MS, grace.signal).then(() => 'grace')])) === 'grace') kill(child, 'SIGKILL');
      grace.abort();
    }
    const got = await ended;
    flushOut();
    flushErr();
    return { ...got, timedOut, output };
  }

  // ------------------------------------------------------------------ one attempt
  const finish = async (rec, report) => {
    const last = rec.requeue ? { id: rec.id, state: 'requeued', endedAt: clock.now(), why: rec.requeue } : { id: rec.id, endedAt: clock.now(), ...report };
    save(rec, last); // on disk first: a crash during the cleanup still resends it
    // what the agent or a test left running (a dev server, a worker) dies with the attempt: it may have left the group
    await stopLeftIn(paths(rec.id).dir);
    if (existsSync(paths(rec.id).tree)) await git(join(folder, rec.spec.project), ['worktree', 'remove', '--force', paths(rec.id).tree]);
    rec.report = last;
    rec.active = false;
    onEnd('attempt');
  };

  async function attempt(rec) {
    const { spec } = rec;
    const deadline = clock.now() + spec.timeLimitMs;
    const { file, tree } = paths(rec.id);
    await checkout(rec);
    if (rec.requeue) return finish(rec, {});
    const text = spec.instructions ?? instructions(spec); // a plan's own, written by `runline work plan` (R)
    writeFileSync(file, text);
    const agentEnv = { ...attemptEnv(rec.env, spec.removeEnv, spec.id), RUNLINE_INSTRUCTIONS: file };
    const polling = spec.branch ? pollPushes(rec) : null;
    const said = [];
    // each line read with the row of the order's runner; a v1 order runs the default runner's line
    const heard = (line, stream) => {
      const got = readLine(spec.agent?.runner ?? DEFAULT_RUNNER, line, { attempt: spec.id, at: clock.now() }, stream);
      if (spec.kind === 'review' && got.said !== null) said.push(redact(got.said)); // findings leave the machine in the report
      if (got.usage) samples.push({ ...got.usage, account: got.usage.account ?? spec.account });
      rec.limited ||= Boolean(got.limit);
    };
    const agent = await runProgram(rec, agentArgs(spec, { file, text }), { cwd: tree, env: agentEnv, deadline, onLine: heard });
    rec.wake.abort();
    await polling;
    if (agent.error) note(rec, `runline: the agent did not start: ${agent.error.message}\n`);
    if (rec.requeue) return finish(rec, {});
    const result = spec.kind === 'review' ? reviewOf(agent, said) : spec.kind === 'plan' ? await planOf(rec, agent) : verdict(await proof(rec, agent, deadline, agentEnv));
    // A limit message ends the attempt through no fault of the task: it goes back to the queue.
    if (rec.limited && result.state !== 'done') rec.requeue = 'usage';
    return finish(rec, result);
  }

  function reviewOf(agent, said) {
    if (agent.timedOut) return { state: 'failed', reason: { kind: 'time-limit' } };
    if (agent.code !== 0) return { state: 'failed', reason: { kind: 'exit', code: agent.code ?? -1 } };
    return { state: 'reviewed', findings: findingsOf(said) };
  }

  /**
   * A plan attempt (`runline work plan`, R): what the agent left in the worktree, committed by the
   * runner on no branch, so that its commit outlives the worktree in the clone. Never pushed.
   */
  async function planOf(rec, agent) {
    if (agent.timedOut) return { state: 'failed', reason: { kind: 'time-limit' } };
    if (agent.code !== 0) return { state: 'failed', reason: { kind: 'exit', code: agent.code ?? -1 } };
    const { tree } = paths(rec.id);
    await must(tree, ['add', '-A'], 'git add');
    await git(tree, ['-c', 'user.name=runline', '-c', 'user.email=runline@localhost', '-c', 'commit.gpgsign=false', 'commit', '-q', '--no-verify', '-m', `plan ${rec.spec.change}`]);
    const head = await headOf(rec);
    return head === rec.spec.from ? { state: 'failed', reason: { kind: 'no-commit' } } : { state: 'done', head };
  }

  /** The facts of a work or fix attempt, read by the runner itself after the agent ended. */
  /** The environment the merge gives the full suite (`checkEnv`), with an empty HOME and TMPDIR of the attempt's own. */
  async function suiteEnv(rec, spec) {
    const home = join(paths(rec.id).dir, 'suite-home');
    const tmp = join(paths(rec.id).dir, 'suite-tmp');
    for (const dir of [home, tmp]) {
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
    return checkEnv(rec.env, { keep: spec.mergeEnv, remove: spec.removeEnv, home, tmp, attempt: spec.id });
  }

  async function proof(rec, agent, deadline, agentEnv) {
    const { spec } = rec;
    const { tree } = paths(rec.id);
    // a script need not commit nor tick: the runner commits what it changed, its task ticked (4.1)
    if (spec.agent?.runner === 'script' && !agent.timedOut && agent.code === 0) await commitScript({ tree, spec, git });
    const head = await headOf(rec);
    const facts = {
      timedOut: agent.timedOut, exitCode: agent.code, newCommit: Boolean(head) && head !== spec.from, head,
      ticked: false, testsRan: false, testsGreen: false, testsOutput: '', checksGreen: false, checksOutput: '', pushed: false,
    };
    if (facts.newCommit) facts.pushed = await push(rec); // kept on the remote, done or not
    if (agent.timedOut || agent.code !== 0 || !facts.newCommit) return facts;
    facts.ticked = isTicked((await git(tree, ['show', `${head}:openspec/changes/${spec.change}/tasks.md`])).out, spec.task);
    if (!facts.ticked) return facts;
    // a fix told a conflict holds the integration head it was told, or it is not done (3.4)
    const onto = spec.found?.cause === 'conflict' ? spec.found.onto : null;
    if (onto && (await git(tree, ['merge-base', '--is-ancestor', onto, head])).code !== 0) {
      facts.unmerged = onto;
      return facts;
    }
    const fileAt = async (commit, path) => {
      const got = await git(tree, ['show', `${commit}:${path}`]);
      return got.code === 0 ? got.out : null;
    };
    const changedSince = async (base) => (await must(tree, ['-c', 'core.quotePath=false', 'diff', '--name-only', '--no-renames', base, head], 'git diff')).split('\n').filter(Boolean);
    facts.testsRan = true;
    facts.testsGreen = true;
    if (spec.research) {
      // a research attempt runs no test: its document, its tick and nothing else, since its work began (4.2)
      const base = onto ?? (spec.kind === 'fix' ? spec.base : null) ?? spec.from;
      const tasksFile = `openspec/changes/${spec.change}/tasks.md`;
      const [before, after] = [await fileAt(base, spec.research), await fileAt(head, spec.research)];
      const { ticks } = tasksChanges({ change: spec.change, task: spec.task, files: [{ path: tasksFile, before: await fileAt(base, tasksFile), after: await fileAt(head, tasksFile) }] });
      facts.research = researchProof({ path: spec.research, changed: await changedSince(base), added: before === null && after !== null, empty: !after?.trim(), ticked: ticks, tasksFile });
      facts.checksGreen = true;
      return facts;
    }
    // the tree the tests run on, when the worktree holds exactly the commit (no file beside it, ignored
    // or not: the merge's copy has none): the merge then need not run the same command again on it
    const exact = (await git(tree, ['status', '--porcelain', '--untracked-files=all', '--ignored'])).out.trim() === '';
    const treeId = exact ? (await git(tree, ['rev-parse', `${head}^{tree}`])).out.trim() : null;
    const tested = [];
    // one record per command that ran, in order: what proved the task, kept with it (5.1)
    facts.evidence = [];
    const shell = async (command, env) => {
      const startedAt = clock.now();
      const run = await runProgram(rec, ['/bin/sh', '-c', command], { cwd: tree, env, deadline, keep: true });
      if (!run.error) facts.evidence.push(evidenceOf({ command, code: run.code ?? -1, ms: clock.now() - startedAt, head, tree: treeId, output: run.output }));
      return run;
    };
    for (const command of ownedTests(spec)) {
      note(rec, `runline: tests: ${command}\n`);
      // the full suite runs as the merge runs it, from nothing; a folder's suite with the agent's environment
      const env = command === spec.tests.full ? await suiteEnv(rec, spec) : agentEnv;
      // read by the shell, as the merger reads tests.full and the stage runner its commands
      const run = await shell(command, env);
      if (run.error) note(rec, `runline: the tests did not start: ${run.error.message}\n`);
      facts.timedOut ||= run.timedOut;
      facts.testsRan &&= !run.error && run.code !== SHELL_NOT_FOUND;
      if (run.code !== 0 && facts.testsGreen) facts.testsCommand = command;
      facts.testsGreen &&= run.code === 0;
      if (run.code !== 0) facts.testsOutput += run.output;
      if (run.error || run.timedOut || rec.requeue) return facts;
      if (treeId && run.code === 0) tested.push({ command, tree: treeId, env: suiteEnvId(env) });
    }
    if (tested.length) facts.tested = tested;
    if (!facts.testsGreen) return facts;
    // the named checks of the task, after its owned tests, in order: the first red one is what a fix is told (3.3)
    for (const { name, command } of spec.checks ?? []) {
      note(rec, `runline: check ${name}: ${command}\n`);
      const run = await shell(command, agentEnv);
      if (run.error) note(rec, `runline: the check did not start: ${run.error.message}\n`);
      facts.timedOut ||= run.timedOut;
      if (run.error || run.timedOut || rec.requeue) return facts;
      if (run.code !== 0) {
        facts.checkRed = { name, command, output: run.output };
        return facts;
      }
    }
    // a rename as its two names: a protected file moved away is changed. A fix that merged the
    // integration head in is judged on what it brings beside that head, as the merger judges it
    const base = onto ?? spec.from;
    const changed = await changedSince(base);
    const touched = protectedFiles(changed, spec.protect);
    // the merger's rule on task lists, so a done attempt is one the merger takes
    const files = [];
    for (const path of changed.filter(isTasksFile)) files.push({ path, before: await fileAt(base, path), after: await fileAt(head, path) });
    const { others } = tasksChanges({ change: spec.change, task: spec.task, files });
    facts.checksGreen = touched.length === 0 && others.length === 0;
    facts.checksOutput = [
      touched.length ? `protected files changed: ${touched.join(', ')}` : '',
      others.length ? `task lists changed beyond the tick of ${spec.task}: ${others.join(', ')}` : '',
    ].filter(Boolean).join('; ');
    return facts;
  }

  /** While the agent runs, its new commits are pushed, so a lost attempt resumes from the last. */
  async function pollPushes(rec) {
    for (;;) {
      await clock.sleep(pushEveryMs, rec.wake.signal);
      if (rec.wake.signal.aborted) return;
      await push(rec);
    }
  }

  return {
    start(spec, ownEnv) {
      const known = records.get(spec.id);
      if (known?.forgotten && !known.active) {
        // its result was acked, and the id is ordered again: a coordinator that lost its state.
        // It is never run twice; the coordinator is told at once, so it orders a new attempt.
        known.report = { id: spec.id, state: 'requeued', endedAt: clock.now(), why: 'lost' };
        known.forgotten = false;
        save(known);
        return;
      }
      if (known || existsSync(paths(spec.id).dir)) return;
      mkdirSync(paths(spec.id).dir, { recursive: true });
      let stop;
      const rec = {
        id: spec.id, spec, env: ownEnv ?? env, active: true, forgotten: false, logAt: 0, logText: '', pushed: null, requeue: null,
        report: { id: spec.id, state: 'running', startedAt: clock.now(), head: null },
        stopped: new Promise((resolve) => { stop = resolve; }),
      };
      rec.stop = stop;
      rec.wake = new AbortController();
      rec.stopped.then(() => rec.wake.abort());
      records.set(spec.id, rec);
      save(rec);
      attempt(rec).catch(async (error) => {
        note(rec, `runline: ${error.message}\n`);
        await finish(rec, { state: 'failed', reason: { kind: 'exit', code: -1 } }).catch(() => {});
      });
    },
    stop(id, why) {
      const rec = records.get(id);
      if (!rec?.active || rec.requeue) return;
      rec.requeue = why;
      rec.stop('stop');
    },
    report: () => [...records.values()].filter((r) => !r.forgotten).map((r) => r.report),
    usage: () => samples.map((s) => ({ ...s })),
    logs() {
      const out = [];
      for (const rec of records.values()) {
        for (let i = 0; i < rec.logText.length; i += MAX_LOG_CHUNK) out.push({ attempt: rec.id, offset: rec.logAt + i, text: rec.logText.slice(i, i + MAX_LOG_CHUNK) });
      }
      return out;
    },
    forget(ack) {
      samples = samples.filter((s) => s.at > ack.usage);
      const touched = new Set();
      for (const { attempt: id, upTo } of ack.logs) {
        const rec = records.get(id);
        if (!rec || upTo <= rec.logAt) continue;
        const cut = Math.min(upTo - rec.logAt, rec.logText.length);
        rec.logText = rec.logText.slice(cut);
        rec.logAt += cut;
        touched.add(rec);
      }
      for (const id of ack.attempts) {
        const rec = records.get(id);
        if (rec && !rec.active) {
          rec.forgotten = true;
          touched.add(rec);
        }
      }
      for (const rec of touched) if (!rec.active) save(rec);
    },
    running: () => [...records.values()].filter((r) => r.active).map((r) => r.id),
  };
}

/** Whether a program name runs: a path to an executable file, or a name found on the path. */
function findProgram(name, cwd, path = '') {
  const runs = (file) => {
    try {
      accessSync(file, constants.X_OK);
      return statSync(file).isFile();
    } catch {
      return false;
    }
  };
  if (name.includes('/')) return runs(resolve(cwd, name));
  return path.split(':').filter(Boolean).some((dir) => runs(join(dir, name)));
}

/**
 * The processes still running from an attempt's folder: their command line names a path in it, or,
 * where /proc tells it, their working folder is in it. `ps` is `ps -Ao pid=,args=`; this process is left out.
 * @param {string} ps
 * @param {string} dir
 * @param {{ self?: number, cwdOf?: (pid: number) => string | null }} [options]
 * @returns {number[]}
 */
export function leftIn(ps, dir, { self = process.pid, cwdOf = () => null } = {}) {
  const inside = (path) => path === dir || path.startsWith(`${dir}/`);
  return ps.split('\n').flatMap((line) => {
    const [, id, args] = /^\s*(\d+)\s+(.*)$/.exec(line) ?? [];
    const pid = Number(id);
    if (!pid || pid === self) return [];
    return args.includes(`${dir}/`) || inside(cwdOf(pid) ?? '') ? [pid] : [];
  });
}

const procCwd = (pid) => {
  try {
    return readlinkSync(`/proc/${pid}/cwd`);
  } catch {
    return null;
  }
};

/** TERM to what still runs from the attempt's folder, KILL to what is left after the grace. Never throws. */
async function stopLeftIn(dir) {
  const find = () => new Promise((done) => {
    execFile('ps', ['-Ao', 'pid=,args='], { maxBuffer: 64 * 1024 * 1024 }, (error, out) => done(error ? [] : leftIn(out, dir, { cwdOf: procCwd })));
  });
  const signal = (pids, name) => {
    for (const pid of pids) {
      try {
        process.kill(pid, name);
      } catch {}
    }
  };
  const first = await find();
  if (!first.length) return;
  signal(first, 'SIGTERM');
  // the KILL is not waited for: the attempt's end is reported now
  setTimeout(() => find().then((left) => signal(left, 'SIGKILL')), KILL_GRACE_MS).unref();
}

/**
 * Stops the process group an attempt's folder records, when it is still there: left alive by a
 * crash of the machine's process. Nothing when the machine started again since (the group id is
 * another process's now), or when none was recorded. TERM, then KILL after the grace.
 * @param {string} file  the attempt's `group` file; its pid is in `<file>.pid`
 */
function stopLeftGroup(file) {
  let pgid;
  let boot;
  try {
    [, boot] = readFileSync(file, 'utf8').split(' ').map(Number);
    pgid = Number(readFileSync(`${file}.pid`, 'utf8'));
  } catch {
    return;
  }
  if (!Number.isSafeInteger(pgid) || pgid <= 1 || Math.abs(boot - bootTime()) > BOOT_SLACK_S) return;
  try {
    process.kill(-pgid, 'SIGTERM');
  } catch {
    return; // no process of that group is left
  }
  setTimeout(() => {
    try {
      process.kill(-pgid, 'SIGKILL');
    } catch {}
  }, KILL_GRACE_MS).unref();
}

/**
 * The agent's argument list for a spec: the order's `agent.argv`, built by the coordinator from the
 * runner table (2.2); only a v1 order, with no agent, runs `spec.command`, or the default line
 * when it has none. Split on spaces, no shell; `{file}` becomes the instructions file, `{text}`
 * its text; with neither, the file is added last. RUNLINE_INSTRUCTIONS and RUNLINE_ATTEMPT are set
 * in its environment. 5b.6.
 * @param {Pick<import('./core/types.js').AttemptSpec, 'command' | 'agent'>} spec
 * @param {{ file: string, text: string }} instructions
 * @returns {string[]}
 */
export function agentArgs(spec, { file, text }) {
  const words = spec.agent?.argv ?? (spec.command ?? AGENT_COMMAND_DEFAULT).trim().split(/\s+/);
  const placed = words.some((word) => /\{(?:file|text)\}/.test(word));
  const args = words.map((word) => word.replace(/\{(file|text)\}/g, (_, name) => (name === 'file' ? file : text)));
  return placed ? args : [...args, file];
}
