// Release decisions (part E, tasks 5b.2, 5b.4, 5b.5). Pure: the stages, their runs, approvals
// and merged commits in, what each stage does next out.

/** @typedef {import('./types.js').Stage} Stage */
/** @typedef {import('./types.js').StageRun} StageRun */

/**
 * What a stage is, derived from its runs: open; busy with a run; stopped after a failure until a
 * later commit passes; broken when its way back failed, until a person acts.
 * @typedef {{ stage: string, live: string | null, passed: string | null }
 *   & ({ state: 'open' } | { state: 'busy', run: number } | { state: 'stopped', failed: string } | { state: 'broken', why: string })} StageStatus
 */

/**
 * What to start next, at most one run per stage. The first stage takes the newest merged commit
 * when it is not busy; a later stage takes only a commit the stage before passed and it has not
 * run; a stage with approvers waits for an approval of that exact commit; a stopped stage takes
 * no promotion, only a newer commit from the stage before (the fix); a broken one takes nothing.
 * @param {{ project: string, stages: Stage[], runs: StageRun[], approvals: import('./types.js').Approval[], merged: { commit: string, at: number }[], now: number }} view
 * @returns {({ kind: 'start', stage: string, commit: string, waitsApproval: boolean } | { kind: 'soak-check', stage: string, seq: number })[]}
 */
export function releaseActions(view) {
  throw new Error('not built: 5b.2');
}

/**
 * @param {{ stages: Stage[], runs: StageRun[] }} view
 * @returns {StageStatus[]}
 */
export function stageStatus(view) {
  throw new Error('not built: 5b.2');
}

/**
 * Where an item is live: the furthest stage whose live commit holds the item's merge commit, and
 * since when. 5b.5.
 * @param {{ mergeCommit: string, stages: Stage[], runs: StageRun[], contains: (ancestor: string, commit: string) => boolean }} input
 * @returns {{ stage: string, since: number } | null}
 */
export function whereIs(input) {
  throw new Error('not built: 5b.5');
}

const notBuilt = () => {
  throw new Error('not built: 5b.4');
};

/**
 * E's verbs of ctl: approve and refuse one commit for one stage, by a person the stage names.
 * Read by core/ctl-rules.js VERBS. @type {Record<string, import('./ctl-rules.js').CtlVerb>}
 */
export const RELEASE_VERBS = {
  approve: { about: 'approve one commit for one stage, as a person the stage names', args: ['project', 'stage', 'commit'], acts: true, decide: notBuilt },
  refuse: { about: 'refuse one commit for one stage, as a person the stage names', args: ['project', 'stage', 'commit'], acts: true, decide: notBuilt },
};
