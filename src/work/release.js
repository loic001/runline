// The stage runner of one project (part E, tasks 5b.3, 5b.5), a worker of the coordinator
// process, which runs as its own user: deploy and check commands run here with an environment
// no attempt reads. One run at a time per stage; a failed check goes back to the last passed
// commit and stops promotions; a failed way back marks the stage broken. Stage branches
// `env/<stage>` move forward only, except by the recorded way back.
//
// `step(now)` never waits for a command: it applies the results that came back, asks the pure
// decisions what to do, and starts each phase as a job. The phase of a run is in the state, so a
// new runner after a crash starts again the phase a run was in, and nothing else.

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { releaseActions, wayBack } from './core/release.js';
import { STAGE_MOVES, stageBranch } from './core/types.js';
import { git as realGit } from './git.js';

/**
 * @typedef {object} StageRunnerDeps
 * @property {import('./core/types.js').Clock | null} [clock]  not read: `step` is given `now`
 * @property {import('./core/types.js').State} state
 * @property {string} project
 * @property {string} folder      the coordinator's clone of the project
 * @property {Record<string, string>} env   the release environment, never an attempt's
 * @property {import('./core/types.js').Stage[] | (() => import('./core/types.js').Stage[])} stages  of the project's work.yaml
 * @property {typeof import('./git.js').git} [git]
 * @property {(command: string, cwd: string, env: Record<string, string>) => Promise<{ code: number, output: string }>} [shell]
 * @property {(why: string) => void} [onEnd]  told when a phase job ends, so the loop steps now rather than at its next period
 */

/** A deploy, check or rollback command, by the shell, with exactly the environment given. */
export function runCommand(command, cwd, env) {
  return new Promise((resolve) => {
    const child = spawn('/bin/sh', ['-c', command], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    const keep = (chunk) => {
      output = (output + chunk).slice(-64 * 1024);
    };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    child.on('error', (error) => resolve({ code: 127, output: `${output}${error.message}\n` }));
    child.on('close', (code) => resolve({ code: code ?? 1, output }));
  });
}

const id = (run) => `${run.project}/${run.stage}/${run.seq}`;
const short = (sha) => (sha ? sha.slice(0, 12) : 'nothing');
const IN_FLIGHT = new Set(['deploying', 'checking', 'rolling-back']);

/**
 * @param {StageRunnerDeps} deps
 * @returns {{ step: (now: number) => Promise<void>, idle: () => Promise<void> }}
 */
export function createStageRunner(deps) {
  const { state, project, folder, env, git = realGit, shell = runCommand, onEnd = () => {} } = deps;
  const stagesOf = () => (typeof deps.stages === 'function' ? deps.stages() : deps.stages);
  /** @type {Map<string, { phase: string, done: Promise<void>, result: { ok: boolean, why: string } | null }>} */
  const jobs = new Map();

  const runsOf = () => state.list('stageRuns', (run) => run.project === project);
  const runOf = (key) => state.get('stageRuns', key);

  /** One move of STAGE_MOVES (or a new run): its row and its event. Callers hold the transaction. */
  function write(run, life, extra = {}) {
    const from = run.life?.state;
    if (from && !Object.hasOwn(STAGE_MOVES, `${from}>${life.state}`)) throw new Error(`not a stage move: ${from}>${life.state}`);
    const next = { ...run, life };
    state.put('stageRuns', { ...next, id: id(next) });
    state.append('events', {
      at: life.at ?? extra.at, item: null, project, stage: run.stage, commit: run.commit, seq: run.seq,
      state: life.state, cause: life.why ?? extra.cause ?? null, ...('to' in life && { to: life.to }), ...extra,
    });
    return next;
  }
  const move = (run, life, extra) => state.transaction(() => write(run, life, extra));

  const envFor = (stage, commit) => ({ ...env, RUNLINE_PROJECT: project, RUNLINE_STAGE: stage, RUNLINE_COMMIT: commit ?? '' });

  /** A worktree of the coordinator's clone, one per stage, at the commit. */
  async function checkout(stage, commit) {
    if ((await git(folder, ['cat-file', '-e', `${commit}^{commit}`])).code !== 0) {
      const fetched = await git(folder, ['fetch', '-q', 'origin']);
      if (fetched.code !== 0) return { ok: false, why: `git fetch failed: ${fetched.err.trim()}` };
    }
    const path = join(folder, '.git', 'runline', 'stages', stage);
    const got = existsSync(path)
      ? await git(path, ['checkout', '-q', '--detach', '-f', commit])
      : await git(folder, ['worktree', 'add', '-q', '--detach', '-f', path, commit]);
    return got.code === 0 ? { ok: true, path } : { ok: false, why: `the commit could not be checked out: ${got.err.trim()}` };
  }

  async function command(stageName, commit, line, what) {
    const place = await checkout(stageName, commit);
    if (!place.ok) return place;
    const { code } = await shell(line, place.path, envFor(stageName, commit));
    return code === 0 ? { ok: true, why: `${what} ended 0` } : { ok: false, why: `${what} ended ${code}` };
  }

  /** Deploys a commit to a stage: its command, or its branch; then the stage branch is moved to it. */
  async function deploy(stage, commit, back) {
    if (stage.deploy.kind === 'command') {
      const done = await command(stage.name, commit, stage.deploy.command, 'the deploy command');
      if (!done.ok) return done;
    }
    const moved = await moveStageBranch({ folder, stage: stage.name, commit, back, git });
    return moved.moved || moved.why === 'already there' ? { ok: true, why: moved.why } : { ok: false, why: `${stageBranch(stage.name)} was not moved: ${moved.why}` };
  }

  /** The way back to `to`: the stage's rollback command, or deploying `to` again; then its check. */
  async function goBack(stage, run, to) {
    if (stage.rollback) {
      const done = await command(stage.name, to ?? run.commit, stage.rollback, 'the rollback command');
      if (!done.ok) return done;
      if (to) {
        const moved = await moveStageBranch({ folder, stage: stage.name, commit: to, back: true, git });
        if (!moved.moved && moved.why !== 'already there') return { ok: false, why: `${stageBranch(stage.name)} was not moved back: ${moved.why}` };
      }
    } else if (to) {
      const done = await deploy(stage, to, true);
      if (!done.ok) return done;
    }
    if (!to) return { ok: true, why: 'nothing passed this stage before: nothing to go back to' };
    const checked = await command(stage.name, to, stage.check, 'the check');
    return checked.ok ? { ok: true, why: 'the way back and its check passed' } : checked;
  }

  function start(run, phase, work) {
    const key = id(run);
    if (jobs.has(key)) return;
    const job = { phase, result: null, done: null };
    job.done = work().then((result) => {
      job.result = result;
    }, (error) => {
      job.result = { ok: false, why: error.message };
    }).then(() => onEnd('stage'));
    jobs.set(key, job);
  }

  const stageNamed = (name) => stagesOf().find((stage) => stage.name === name);

  /** Starts the job of the phase a run is in, when none runs: after a move, or after a crash. */
  function resume(run) {
    const stage = stageNamed(run.stage);
    if (!stage) return;
    if (run.life.state === 'deploying') start(run, 'deploying', () => deploy(stage, run.commit, false));
    else if (run.life.state === 'checking') start(run, 'checking', () => command(stage.name, run.commit, stage.check, 'the check'));
    else if (run.life.state === 'rolling-back') start(run, 'rolling-back', () => goBack(stage, run, run.life.to));
  }

  /** What a finished job means for its run, when the run is still in that phase. */
  function apply(key, job, now) {
    const run = runOf(key);
    const stage = run && stageNamed(run.stage);
    if (!run || !stage || run.life.state !== job.phase) return;
    const { ok, why } = job.result;
    let next;
    if (job.phase === 'deploying') next = ok ? move(run, { state: 'checking', at: now }) : move(run, { state: 'failed', at: now, why: `${why}` });
    else if (job.phase === 'checking') {
      if (!ok) next = move(run, { state: 'failed', at: now, why: 'the check failed' });
      else next = stage.soakMs ? move(run, { state: 'soaking', at: now, until: now + stage.soakMs }) : move(run, { state: 'passed', at: now });
    } else if (job.phase === 'soaking') {
      if (!ok) next = move(run, { state: 'failed', at: now, why: 'the check failed during the soak' });
      else if (now >= run.life.until) next = move(run, { state: 'passed', at: now });
      else state.put('stageRuns', { ...run, id: key, life: { ...run.life, at: now } });
    } else if (job.phase === 'rolling-back') {
      next = ok ? move(run, { state: 'rolled-back', at: now, to: run.life.to }) : move(run, { state: 'broken', at: now, why: `the way back failed: ${why}` });
    }
    if (next) resume(next);
  }

  /** The merged items whose commit the failed one holds and the one gone back to does not. */
  async function itemsBetween(to, failed) {
    const holds = async (ancestor, commit) => (await git(folder, ['merge-base', '--is-ancestor', ancestor, commit])).code === 0;
    const items = [];
    for (const merge of state.list('merges', (row) => row.project === project && row.life?.state === 'merged')) {
      if (await holds(merge.life.commit, failed) && !(to && await holds(merge.life.commit, to))) items.push(merge.item);
    }
    return items.sort();
  }

  async function act(action, now) {
    const stage = stageNamed(action.stage);
    if (action.kind === 'start') {
      const seq = Math.max(0, ...runsOf().filter((run) => run.stage === action.stage).map((run) => run.seq)) + 1;
      const run = { project, stage: action.stage, commit: action.commit, seq, life: null };
      resume(move(run, action.waitsApproval ? { state: 'awaiting-approval' } : { state: 'deploying', at: now }, { at: now }));
      return;
    }
    const found = runsOf().find((one) => one.stage === action.stage && one.seq === action.seq);
    // a run awaiting approval stands for the commit it offers, or the older one a person approved
    const run = action.commit && action.commit !== found.commit ? { ...found, commit: action.commit } : found;
    if (action.kind === 'offer') {
      state.transaction(() => {
        state.put('stageRuns', { ...run, id: id(run) });
        state.append('events', { at: now, item: null, project, stage: run.stage, commit: run.commit, seq: run.seq, state: run.life.state, cause: 'offered: the newest commit the stage before passed' });
      });
    } else if (action.kind === 'approved') resume(move(run, { state: 'deploying', at: now }, { by: action.by }));
    else if (action.kind === 'refused') {
      // nothing was deployed: the way back is to stay where the stage is
      const to = wayBack(runsOf(), action.stage, run.seq);
      state.transaction(() => {
        const failed = write(run, { state: 'failed', at: now, why: `refused by ${action.by}` }, { by: action.by });
        const going = write(failed, { state: 'rolling-back', at: now, to }, { cause: 'refused: nothing was deployed', items: [] });
        write(going, { state: 'rolled-back', at: now, to });
      });
    } else if (action.kind === 'soak-check') start(run, 'soaking', () => command(stage.name, run.commit, stage.check, 'the check'));
    else if (action.kind === 'roll-back') {
      const items = await itemsBetween(action.to, run.commit);
      resume(move(run, { state: 'rolling-back', at: now, to: action.to }, { cause: `going back to ${short(action.to)}`, items }));
    }
  }

  async function step(now) {
    for (const [key, job] of jobs) {
      if (!job.result) continue;
      jobs.delete(key);
      apply(key, job, now);
    }
    const stages = stagesOf();
    if (!stages.length) return;
    const runs = runsOf();
    for (const run of runs) if (IN_FLIGHT.has(run.life.state)) resume(run);
    const merged = state.list('merges', (row) => row.project === project && row.life?.state === 'merged').map((row) => ({ commit: row.life.commit, at: row.life.at }));
    const approvals = state.list('approvals', (row) => row.project === project);
    for (const action of releaseActions({ project, stages, runs, approvals, merged, now })) {
      if (action.kind === 'soak-check' && jobs.has(`${project}/${action.stage}/${action.seq}`)) continue;
      await act(action, now);
    }
  }

  /** Resolves when every job started so far has ended (tests, and a coordinator that stops). */
  const idle = async () => {
    await Promise.all([...jobs.values()].map((job) => job.done));
  };

  return { step, idle };
}

/**
 * Moves `env/<stage>` to `commit` on the remote, forward only (the commit must contain the
 * branch's head), unless `back` names the recorded way back. 5b.5.
 * @param {{ folder: string, stage: string, commit: string, back: boolean, git?: typeof import('./git.js').git }} input
 * @returns {Promise<{ moved: boolean, why: string }>}
 */
export async function moveStageBranch({ folder, stage, commit, back, git = realGit }) {
  const ref = `refs/heads/${stageBranch(stage)}`;
  const listed = await git(folder, ['ls-remote', 'origin', ref]);
  if (listed.code !== 0) return { moved: false, why: `the remote was not read: ${listed.err.trim()}` };
  const head = listed.out.split(/\s/)[0] || null;
  if (head === commit) return { moved: false, why: 'already there' };
  if (head && !back) {
    await git(folder, ['fetch', '-q', 'origin', ref]);
    const forward = await git(folder, ['merge-base', '--is-ancestor', head, commit]);
    if (forward.code !== 0) return { moved: false, why: `not forward: ${short(commit)} does not hold ${short(head)}, the head of ${stageBranch(stage)}` };
  }
  const lease = head ? [`--force-with-lease=${ref}:${head}`] : [];
  const pushed = await git(folder, ['push', '-q', ...(back ? lease : []), 'origin', `${commit}:${ref}`]);
  if (pushed.code !== 0) return { moved: false, why: `git push failed: ${pushed.err.trim()}` };
  return { moved: true, why: back && head ? 'moved back' : 'moved forward' };
}
