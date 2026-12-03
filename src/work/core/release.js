// Release decisions (part E, tasks 5b.2, 5b.4, 5b.5). Pure: the stages, their runs, approvals
// and merged commits in, what each stage does next out.

import { isSha } from './types.js';

/** @typedef {import('./types.js').Stage} Stage */
/** @typedef {import('./types.js').StageRun} StageRun */

/**
 * What a stage is, derived from its runs: open; busy with a run; stopped after a failure until a
 * later commit passes; broken when its way back failed, until a person acts.
 * @typedef {{ stage: string, live: string | null, passed: string | null }
 *   & ({ state: 'open' } | { state: 'busy', run: number } | { state: 'stopped', failed: string } | { state: 'broken', why: string })} StageStatus
 */

/** How often a soaking stage runs its check again. */
export const SOAK_CHECK_EVERY_MS = 60_000;

/**
 * What the runs of one stage say, read in seq order, optionally only those before `beforeSeq`:
 * the live commit, the last passed, the run in progress, and the state of the stage beneath it
 * (open, stopped from a failure until a later commit passes, broken until a person acts).
 */
function historyOf(runs, stage, beforeSeq = Infinity) {
  const own = runs.filter((run) => run.stage === stage && run.seq < beforeSeq).toSorted((a, b) => a.seq - b.seq);
  let live = null;
  let passed = null;
  let under = { state: 'open' };
  let brokenAt = null;
  let busy = null;
  for (const run of own) {
    const { life } = run;
    if (life.state === 'passed') {
      [live, passed, under] = [run.commit, run.commit, { state: 'open' }];
    } else if (life.state === 'rolled-back') {
      [live, under] = [life.to, { state: 'stopped', failed: run.commit }];
    } else if (life.state === 'broken') {
      [live, under, brokenAt] = [null, { state: 'broken', why: life.why }, life.at];
    } else {
      busy = run;
      if (life.state === 'failed' || life.state === 'rolling-back') under = { state: 'stopped', failed: run.commit };
    }
  }
  return { live, passed, under, brokenAt, busy, ran: new Set(own.map((run) => run.commit)) };
}

/** The commit a failed run of a stage goes back to: what was live there before it. Null: nothing was. */
export const wayBack = (runs, stage, seq) => historyOf(runs, stage, seq).live;

/** The last verdict given on one commit for one stage, or null. */
function verdictOn(approvals, project, stage, commit) {
  return approvals
    .filter((one) => one.project === project && one.stage === stage && one.commit === commit)
    .toSorted((a, b) => a.at - b.at || a.request - b.request)
    .at(-1) ?? null;
}

/**
 * What to do next, at most one run per stage. The first stage takes the newest merged commit
 * when it is not busy; a later stage takes only the last commit the stage before passed, and
 * nothing while that stage is stopped or broken; a stage never takes a commit it already ran
 * (after a failure, only a newer commit, the fix, goes through). A run waiting for approval moves
 * on the last verdict on its exact commit; a soaking run is checked again every minute and when
 * its time is over; a failed run goes back to what was live before it. A broken stage takes
 * nothing until a person approves a commit there after it broke.
 * @param {{ project: string, stages: Stage[], runs: StageRun[], approvals: import('./types.js').Approval[], merged: { commit: string, at: number }[], now: number }} view
 * @returns {ReleaseAction[]}
 */
export function releaseActions({ project, stages, runs, approvals, merged, now }) {
  const newest = merged.toSorted((a, b) => b.at - a.at)[0]?.commit ?? null;
  const actions = [];
  for (const stage of stages) {
    const own = historyOf(runs, stage.name);
    const { busy } = own;
    if (busy) {
      const { life } = busy;
      if (life.state === 'awaiting-approval') {
        const verdict = verdictOn(approvals, project, stage.name, busy.commit);
        if (verdict) actions.push({ kind: verdict.verdict === 'approve' ? 'approved' : 'refused', stage: stage.name, seq: busy.seq, by: verdict.by });
      } else if (life.state === 'soaking' && (now >= life.at + SOAK_CHECK_EVERY_MS || now >= life.until)) {
        actions.push({ kind: 'soak-check', stage: stage.name, seq: busy.seq });
      } else if (life.state === 'failed') {
        actions.push({ kind: 'roll-back', stage: stage.name, seq: busy.seq, to: wayBack(runs, stage.name, busy.seq) });
      }
      continue;
    }
    const source = stage.from === 'merges' ? null : historyOf(runs, stage.from);
    if (own.under.state === 'broken') {
      const may = source ? new Set(runs.filter((run) => run.stage === stage.from && run.life.state === 'passed').map((run) => run.commit)) : new Set(merged.map((one) => one.commit));
      const acted = approvals
        .filter((one) => one.project === project && one.stage === stage.name && one.verdict === 'approve' && one.at > own.brokenAt && may.has(one.commit))
        .toSorted((a, b) => a.at - b.at || a.request - b.request)
        .at(-1);
      if (acted) actions.push({ kind: 'start', stage: stage.name, commit: acted.commit, waitsApproval: stage.approve.length > 0 });
      continue;
    }
    if (source && source.under.state !== 'open') continue;
    const commit = source ? source.passed : newest;
    if (commit && !own.ran.has(commit)) actions.push({ kind: 'start', stage: stage.name, commit, waitsApproval: stage.approve.length > 0 });
  }
  return actions;
}

/**
 * @typedef {{ kind: 'start', stage: string, commit: string, waitsApproval: boolean }
 *   | { kind: 'approved' | 'refused', stage: string, seq: number, by: string }
 *   | { kind: 'soak-check', stage: string, seq: number }
 *   | { kind: 'roll-back', stage: string, seq: number, to: string | null }} ReleaseAction
 */

/**
 * @param {{ stages: Stage[], runs: StageRun[] }} view
 * @returns {StageStatus[]}
 */
export function stageStatus({ stages, runs }) {
  return stages.map((stage) => {
    const { live, passed, under, busy } = historyOf(runs, stage.name);
    return { stage: stage.name, live, passed, ...(busy ? { state: 'busy', run: busy.seq } : under) };
  });
}

/**
 * Where an item is live: the furthest stage whose live commit holds the item's merge commit, and
 * since when. 5b.5.
 * @param {{ mergeCommit: string, stages: Stage[], runs: StageRun[], contains: (ancestor: string, commit: string) => boolean }} input
 * @returns {{ stage: string, since: number } | null}
 */
export function whereIs({ mergeCommit, stages, runs, contains }) {
  let found = null;
  for (const stage of stages) {
    let since = null;
    for (const run of runs.filter((one) => one.stage === stage.name).toSorted((a, b) => a.seq - b.seq)) {
      const { life } = run;
      const live = life.state === 'passed' ? run.commit : life.state === 'rolled-back' ? life.to : life.state === 'broken' ? null : undefined;
      if (live === undefined) continue; // a run in progress changes nothing that counts as live yet
      if (live && contains(mergeCommit, live)) since ??= life.at;
      else since = null;
    }
    if (since !== null) found = { stage: stage.name, since };
  }
  return found;
}

/**
 * Where each merged item of one project is live: item to the furthest stage, or null. A project's
 * merges sit in merge order on its integration branch, so a merge commit holds every merge of
 * that project made before it: containment is that order, with no git to read.
 * @param {{ merges: import('./types.js').Merge[], stages: Stage[], runs: StageRun[] }} view  the merges and runs of the project
 * @returns {Map<string, string | null>}
 */
export function liveStages({ merges, stages, runs }) {
  const merged = merges.filter((m) => m.life.state === 'merged').toSorted((a, b) => a.life.at - b.life.at);
  const order = new Map(merged.map((m, i) => [m.life.commit, i]));
  const contains = (ancestor, commit) => order.has(ancestor) && order.has(commit) && order.get(ancestor) <= order.get(commit);
  return new Map(merged.map((merge) => [merge.item, whereIs({ mergeCommit: merge.life.commit, stages, runs, contains })?.stage ?? null]));
}

/**
 * The verdict of a named person on one commit for one stage. Refused, with the rule: from an
 * attempt; for a project or stage that is not there; from a person the stage does not name (the
 * people of the project, for a stage that names none and is broken); for a commit the stage
 * before never passed; for a commit the stage already ran, unless it waits for this verdict or the
 * stage is broken. A first stage takes merged commits, which this view does not hold: its runner
 * starts only a merged commit whatever is approved.
 * @param {'approve' | 'refuse'} verdict
 * @returns {import('./ctl-rules.js').CtlVerb['decide']}
 */
const judge = (verdict) => (request, view) => {
  const { caller, args } = request;
  const no = (rule) => ({ ok: false, rule });
  if (caller.kind === 'attempt') return no('an attempt never approves nor refuses a stage: only a named person does');
  const project = view.projects.find((one) => one.project === args.project);
  if (!project) return no(`no project ${args.project}`);
  const stage = project.stages.find((one) => one.name === args.stage);
  if (!stage) return no(`${project.project} has no stage ${args.stage}`);
  if (!isSha(args.commit)) return no('takes a full commit id, 40 hex characters: one exact commit');
  const runs = view.stageRuns.filter((run) => run.project === project.project);
  const own = historyOf(runs, stage.name);
  const broken = own.under.state === 'broken' && !own.busy;
  const approvers = stage.approve.length ? stage.approve : broken ? project.people : [];
  if (!approvers.length) return no(`${stage.name} asks no approval: it is deployed without a person`);
  if (!approvers.includes(caller.name)) return no(`${caller.name} is not named to approve ${stage.name}: ${approvers.join(', ')} may`);
  if (stage.from !== 'merges' && !runs.some((run) => run.stage === stage.from && run.commit === args.commit && run.life.state === 'passed')) {
    return no(`${stage.from} never passed ${args.commit.slice(0, 12)}: a commit reaches ${stage.name} only after it`);
  }
  const waiting = own.busy?.commit === args.commit && own.busy.life.state === 'awaiting-approval';
  if (own.ran.has(args.commit) && !waiting && !broken) return no(`${stage.name} already ran ${args.commit.slice(0, 12)}: a verdict is given before a run`);
  const approval = { project: project.project, stage: stage.name, commit: args.commit, verdict, by: caller.name, at: view.now, request: request.seq };
  // a verdict may come before its run; said when the stage waits for another commit first
  const first = own.busy?.life.state === 'awaiting-approval' && !waiting ? `; ${stage.name} awaits ${own.busy.commit.slice(0, 12)} first` : '';
  return { ok: true, effects: [{ kind: 'approval', approval }], result: `${caller.name} ${verdict === 'approve' ? 'approved' : 'refused'} ${args.commit.slice(0, 12)} for ${stage.name}${first}` };
};

/**
 * E's verbs of ctl: approve and refuse one commit for one stage, by a person the stage names.
 * Read by core/ctl-rules.js VERBS. @type {Record<string, import('./ctl-rules.js').CtlVerb>}
 */
export const RELEASE_VERBS = {
  approve: { about: 'approve one commit for one stage, as a person the stage names', args: ['project', 'stage', 'commit'], acts: true, decide: judge('approve') },
  refuse: { about: 'refuse one commit for one stage, as a person the stage names', args: ['project', 'stage', 'commit'], acts: true, decide: judge('refuse') },
};
