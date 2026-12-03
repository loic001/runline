// Release decisions (part E, core/release.js releaseActions): one commit promoted stage by stage.
import assert from 'node:assert/strict';
import { contract, deepFreeze, SHA } from './harness.js';
import { fakeReleaseActions } from '../fakes/cores.js';

const IMPLEMENTATIONS = [
  ['fake', () => fakeReleaseActions],
  ['real', async () => (await import('../../../src/work/core/release.js')).releaseActions],
];
const STAGES = [
  { name: 'development', from: 'merges', deploy: { kind: 'branch' }, check: 'npm run check:dev', soakMs: 0, approve: [], rollback: null },
  { name: 'staging', from: 'development', deploy: { kind: 'command', command: 'npm run deploy:staging' }, check: 'npm run check:staging', soakMs: 600_000, approve: [], rollback: null },
  { name: 'production', from: 'staging', deploy: { kind: 'command', command: 'npm run deploy:prod' }, check: 'npm run check:prod', soakMs: 0, approve: ['maya'], rollback: null },
];
const [A, B] = [SHA('a'), SHA('b')];
const run = (stage, commit, seq, life) => ({ project: 'harbour', stage, commit, seq, life });
const view = (runs, merged = [{ commit: A, at: 1 }, { commit: B, at: 2 }]) => deepFreeze({ project: 'harbour', stages: STAGES, runs, approvals: [], merged, now: 100 });
const starts = (actions) => actions.filter((a) => a.kind === 'start').map((a) => [a.stage, a.commit, a.waitsApproval]);

contract('the first stage takes the newest merge, and nothing else moves', IMPLEMENTATIONS, (releaseActions) => {
  assert.deepEqual(starts(releaseActions(view([]))), [['development', B, false]]);
});

contract('a busy stage takes nothing; a later stage takes only what the one before passed', IMPLEMENTATIONS, (releaseActions) => {
  const runs = [run('development', A, 1, { state: 'passed', at: 5 }), run('development', B, 2, { state: 'checking', at: 6 })];
  assert.deepEqual(starts(releaseActions(view(runs))), [['staging', A, false]]);
});

contract('a stage with approvers starts the commit the one before passed, waiting for an approval', IMPLEMENTATIONS, (releaseActions) => {
  const runs = [run('development', B, 2, { state: 'passed', at: 5 }), run('staging', A, 1, { state: 'passed', at: 7 }), run('staging', B, 3, { state: 'soaking', at: 8, until: 9 })];
  assert.deepEqual(starts(releaseActions(view(runs))), [['production', A, true]]);
});
