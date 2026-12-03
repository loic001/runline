// Where two parts meet, with both real: what one writes is what the other reads. The faults of
// the whole are in test/work/e2e.test.js; these pin each seam alone, so a break names its seam.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FLEET, SHA, fleetOf, ordersOf, snapshotOf } from './fleet.js';
import { fakeClock } from './fakes/clock.js';
import { openState } from '../../src/work/state.js';
import { STATE_FILE } from '../../src/work/coordinator.js';
import { applyRequests, runCtl, submit } from '../../src/work/ctl.js';
import { nextRun, specOf } from '../../src/work/core/attempts.js';
import { readWork } from '../../src/work/core/work-file.js';

const slots = (by) => ({ ...FLEET, machines: FLEET.machines.map((m) => ({ ...m, slots: by[m.name] ?? 0 })) });
const MAYA = { kind: 'person', name: 'maya' };
const SAM = { kind: 'person', name: 'sam' };

/** A snapshot whose work file is read by the real reader, so the real specOf finds every key. */
const realSnapshot = () => ({
  ...snapshotOf(),
  work: readWork('version: 1\nproject: atlas\nintegration: integ/main\nrun: [billing]\npeople: [maya, sam]\ntests: { full: npm test }\n').work,
});

test('a pause asked through ctl is the pause the coordinator reads: nothing is placed until resumed', async () => {
  const fleet = fleetOf({ fleet: slots({ beta: 1 }), parts: { applyRequests } });
  submit(fleet.state, { caller: MAYA, verb: 'pause', args: { project: 'atlas' } }, fleet.clock.now());
  await fleet.round();
  await fleet.round();
  assert.deepEqual(fleet.state.list('attempts'), [], 'a paused project places nothing');
  assert.equal(fleet.state.list('requests')[0].life.state, 'applied');
  submit(fleet.state, { caller: MAYA, verb: 'resume', args: { project: 'atlas' } }, fleet.clock.now());
  await fleet.round();
  assert.deepEqual(fleet.state.list('attempts').map((a) => a.id), ['atlas/billing/1.1/a1']);
});

test('ctl writes its request in the state file the coordinator holds', async () => {
  const root = mkdtempSync(join(tmpdir(), 'runline-seam-'));
  mkdirSync(join(root, '.runline'));
  openState(join(root, STATE_FILE)).close();
  const said = [];
  const code = await runCtl(['status'], { cwd: root, print: (t) => said.push(t), complain: (t) => said.push(t), env: { USER: 'maya' }, clock: fakeClock(), timeoutMs: 0 });
  assert.equal(code, 1, 'no coordinator answered');
  const state = openState(join(root, STATE_FILE));
  assert.deepEqual(state.list('requests').map((r) => [r.verb, r.caller.name]), [['status', 'maya']]);
  state.close();
});

test('the numbers of a merged item are held as merged, never given again', async () => {
  const project = () => {
    const snapshot = snapshotOf();
    return { ...snapshot, work: { ...snapshot.work, numbered: { migrations: { folder: 'db', name: 'NNNN_*.sql' } } } };
  };
  const fleet = fleetOf({ fleet: slots({}), project });
  const item = 'atlas/billing/1.1';
  fleet.state.put('reservations', { id: 'atlas/migrations/15', project: 'atlas', resource: 'migrations', number: 15, item, state: 'held', at: 1 });
  fleet.state.put('reservations', { id: 'atlas/migrations/16', project: 'atlas', resource: 'migrations', number: 16, item: 'atlas/billing/1.2', state: 'held', at: 1 });
  fleet.state.put('merges', { project: 'atlas', item, attempt: `${item}/a1`, life: { state: 'merged', at: 2, commit: SHA('m') } });
  await fleet.round();
  assert.deepEqual(fleet.state.list('reservations').map((r) => [r.number, r.state]), [[15, 'merged'], [16, 'held']]);
});

test('an approval by a person the stage does not name is refused and logged with its caller; the named one is stored with its id', () => {
  const state = openState(':memory:');
  const commit = SHA('c');
  const production = { name: 'production', from: 'merges', deploy: { kind: 'command', command: 'sh deploy.sh' }, check: 'sh check.sh', soakMs: 0, approve: ['maya'], rollback: null };
  const view = (now) => ({ now, projects: [{ project: 'harbour', people: ['maya', 'sam'], stages: [production], forbids: [] }], items: [], stageRuns: [] });
  const ask = (caller, verb, args) => submit(state, { caller, verb, args }, 10);
  ask(SAM, 'approve', { project: 'harbour', stage: 'production', commit });
  ask(MAYA, 'approve', { project: 'harbour', stage: 'production', commit });
  ask(SAM, 'log', {});
  applyRequests(state, view, 20);
  const [refused, approved, log] = state.list('requests');
  assert.deepEqual([refused.life.state, refused.caller], ['refused', SAM]);
  assert.match(refused.life.rule, /sam is not named to approve production: maya may/);
  assert.equal(approved.life.state, 'applied');
  assert.deepEqual(state.list('approvals').map((a) => [a.id, a.verdict, a.by]), [[`harbour/production/${commit}/maya`, 'approve', 'maya']]);
  assert.match(log.life.result, new RegExp(`#1 sam approve --project harbour --stage production --commit ${commit}: refused, sam is not named`));
});

test('a review is told the commit the work started from, and a fix the findings it answers', async () => {
  const fleet = fleetOf({ fleet: slots({ beta: 1 }), project: realSnapshot, parts: { nextRun, specOf } });
  const runner = fleet.machines.beta.runner;
  await fleet.round();
  await fleet.round();
  runner.finish('atlas/billing/1.1/a1', { state: 'done', endedAt: 5, head: SHA('b') });
  await fleet.round();
  await fleet.round();
  const review = ordersOf(fleet.state, 'beta').run[0];
  assert.deepEqual([review.id, review.kind, review.from, review.base], ['atlas/billing/1.1/a2', 'review', SHA('b'), SHA('1')]);
  runner.finish(review.id, { state: 'reviewed', endedAt: 6, findings: ['the table has no index'] });
  await fleet.round();
  await fleet.round();
  const fix = ordersOf(fleet.state, 'beta').run[0];
  assert.deepEqual([fix.id, fix.kind, fix.from, fix.findings], ['atlas/billing/1.1/a3', 'fix', SHA('b'), ['the table has no index']]);
});
