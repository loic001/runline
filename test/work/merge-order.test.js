// Merge order and merge refusals (part D, tasks 5.1, 5.2), on snapshots.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nextMerges, refusals } from '../../src/work/core/merge-order.js';
import { deepFreeze, SHA } from './contracts/harness.js';

const item = (task, rank, extra = {}) => ({ id: `atlas/billing/${task}`, project: 'atlas', change: 'billing', task, group: task.split('.')[0], title: task, folders: [], numbered: [], rank, wait: null, ...extra });
const done = (task, n = 1, extra = {}) => ({ id: `atlas/billing/${task}/a${n}`, item: `atlas/billing/${task}`, n, kind: 'work', machine: 'beta', branch: `run/billing/${task}/a${n}`, from: SHA('a'), orderedAt: 1, life: { state: 'done', endedAt: 2, head: SHA('b') }, ...extra });
const ready = (task, rank, touched = [], extra = {}) => ({ item: item(task, rank, extra), attempt: done(task), touched });
/** The first pick of a batch of one: what the merger took before batches. */
const first = (v) => nextMerges(v)[0] ?? null;
const view = (over) => deepFreeze({ project: 'atlas', merges: [], ready: [], running: [], ...over });

test('nothing ready, nothing to merge', () => {
  assert.equal(first(view({})), null);
});

test('the lowest rank merges first, whatever the order of the list', () => {
  assert.deepEqual(first(view({ ready: [ready('2.3', 3), ready('2.1', 1), ready('2.2', 2)] })), { item: 'atlas/billing/2.1', attempt: 'atlas/billing/2.1/a1' });
});

test('one merge at a time: none while a merge of the project is merging', () => {
  const merging = { project: 'atlas', item: 'atlas/billing/1.1', attempt: 'atlas/billing/1.1/a1', life: { state: 'merging', startedAt: 1 } };
  assert.equal(first(view({ merges: [merging], ready: [ready('2.1', 1)] })), null);
});

test('an attempt that has a merge row never merges again, merged, red or refused', () => {
  for (const life of [{ state: 'merged', at: 3, commit: SHA('c') }, { state: 'red', at: 3, output: 'x' }, { state: 'refused', at: 3, rule: 'protected-file', file: '.runline/work.yaml' }]) {
    const row = { project: 'atlas', item: 'atlas/billing/2.1', attempt: 'atlas/billing/2.1/a1', life };
    assert.deepEqual(first(view({ merges: [row], ready: [ready('2.1', 1), ready('2.2', 2)] })), { item: 'atlas/billing/2.2', attempt: 'atlas/billing/2.2/a1' }, life.state);
  }
});

test('an item waits while a folder it touched is owned by an item still running, and the next one goes', () => {
  const running = [item('1.1', 0, { folders: ['packages/db'] })];
  const got = first(view({ running, ready: [ready('2.1', 1, ['packages/db/schema.sql']), ready('2.2', 2, ['apps/api/x.js'])] }));
  assert.equal(got.item, 'atlas/billing/2.2');
  assert.equal(first(view({ running, ready: [ready('2.1', 1, ['packages/db/schema.sql'])] })), null);
});

test('a folder is not a name prefix: packages/db-tools is not packages/db', () => {
  const running = [item('1.1', 0, { folders: ['packages/db'] })];
  assert.equal(first(view({ running, ready: [ready('2.1', 1, ['packages/db-tools/x.js'])] })).item, 'atlas/billing/2.1');
});

test('only the live attempt merges: a requeued or failed attempt, or an older one of the same item, never does', () => {
  const requeued = { item: item('2.1', 1), attempt: done('2.1', 1, { life: { state: 'requeued', endedAt: 2, why: 'lost' } }), touched: [] };
  assert.equal(first(view({ ready: [requeued] })), null);
  const older = { item: item('2.1', 1), attempt: done('2.1', 1), touched: [] };
  const newer = { item: item('2.1', 1), attempt: done('2.1', 2), touched: [] };
  assert.deepEqual(first(view({ ready: [older, newer] })), { item: 'atlas/billing/2.1', attempt: 'atlas/billing/2.1/a2' });
});

test('dependency order: an item that waits for an earlier task of the change does not jump it', () => {
  const waiting = ready('2.2', 1, [], { wait: { kind: 'order', after: 'atlas/billing/2.1' } });
  assert.equal(first(view({ ready: [waiting] })), null);
  assert.equal(first(view({ ready: [waiting, ready('2.1', 2)] })).item, 'atlas/billing/2.1');
});

test('the same view gives the same answer, and the view is not changed', () => {
  const v = view({ ready: [ready('2.3', 3), ready('2.1', 1)] });
  assert.deepEqual(first(v), first(v));
});

// ---------------------------------------------------------------- refusals (5.2)

const facts = (over = {}) => deepFreeze({ attempt: done('2.1'), live: true, changed: ['apps/api/x.js'], protect: ['.runline/', 'openspec/config.yaml'], numbers: [], secrets: [], tasks: { file: 'openspec/changes/billing/tasks.md', ticks: true, others: [] }, pushedTo: [], integration: 'integ/main', ...over });

test('a clean branch has no refusal', () => {
  assert.deepEqual(refusals(facts()), []);
});

test('an expired attempt is refused', () => {
  assert.deepEqual(refusals(facts({ live: false })), [{ rule: 'expired-attempt', file: null }]);
});

test('a protected file is refused with the file named, for a folder and for a single file', () => {
  assert.deepEqual(refusals(facts({ changed: ['apps/a.js', '.runline/work.yaml'] })), [{ rule: 'protected-file', file: '.runline/work.yaml' }]);
  assert.deepEqual(refusals(facts({ changed: ['openspec/config.yaml'] })), [{ rule: 'protected-file', file: 'openspec/config.yaml' }]);
  assert.deepEqual(refusals(facts({ changed: ['.runline-notes.md', 'openspec/config.yaml.bak'] })), []);
});

test('a number used by another item is refused, and a free one is not', () => {
  assert.deepEqual(refusals(facts({ numbers: [{ resource: 'migrations', number: 15, usedBy: 'atlas/billing/1.4' }, { resource: 'migrations', number: 16, usedBy: null }] })), [{ rule: 'number-used', file: 'migrations 15' }]);
});

test('a secret is refused with its file', () => {
  assert.deepEqual(refusals(facts({ secrets: ['apps/api/.env.sample'] })), [{ rule: 'secret', file: 'apps/api/.env.sample' }]);
});

test('a push of main, dev or the integration branch is refused, a push of its own branch is not', () => {
  assert.deepEqual(refusals(facts({ pushedTo: ['main', 'dev', 'integ/main', 'run/billing/2.1/a1', 'refs/heads/main'] })).map((r) => r.file), ['main', 'dev', 'integ/main', 'main']);
  assert.deepEqual(refusals(facts({ pushedTo: ['run/billing/2.1/a1'] })), []);
});

test('every reason is found, not the first only', () => {
  const got = refusals(facts({ live: false, changed: ['.runline/x'], secrets: ['a.txt'], pushedTo: ['dev'] }));
  assert.deepEqual(got.map((r) => r.rule).sort(), ['expired-attempt', 'protected-branch', 'protected-file', 'secret']);
});

// ---------------------------------------------------------------- the critical chain first

const finished = (task, rank, behind, endedAt) => ({ item: item(task, rank, { behind }), attempt: done(task, 1, { life: { state: 'done', endedAt, head: SHA('b') } }), touched: [] });

test('the item with the longest chain behind it merges first, then the one finished first, then the rank', () => {
  assert.equal(first(view({ ready: [finished('2.1', 0, 0, 1), finished('2.2', 1, 3, 9)] })).item, 'atlas/billing/2.2', 'more behind beats age and rank');
  assert.equal(first(view({ ready: [finished('2.1', 0, 1, 9), finished('2.2', 1, 1, 5)] })).item, 'atlas/billing/2.2', 'equal behind: the older finish');
  assert.equal(first(view({ ready: [finished('2.2', 1, 1, 5), finished('2.1', 0, 1, 5)] })).item, 'atlas/billing/2.1', 'equal age: the rank');
});

// ---------------------------------------------------------------- batches (merge.batch)

const names = (picks) => picks.map((p) => p.item.replace('atlas/billing/', ''));

test('a batch of one, the default, is the first pick alone', () => {
  const v = view({ ready: [ready('2.3', 3), ready('2.1', 1), ready('2.2', 2)] });
  assert.deepEqual(nextMerges(v), [first(v)]);
  assert.deepEqual(nextMerges(v, 1), [first(v)]);
});

test('a batch takes the queue in its order, up to its size, the first pick being the one of a batch of one', () => {
  const v = view({ ready: [ready('2.4', 4, ['d']), ready('2.3', 3, ['c']), ready('2.1', 1, ['a']), ready('2.2', 2, ['b'])] });
  assert.deepEqual(names(nextMerges(v, 3)), ['2.1', '2.2', '2.3']);
  assert.deepEqual(names(nextMerges(v, 5)), ['2.1', '2.2', '2.3', '2.4']);
  assert.deepEqual(names(nextMerges(v, 2)), ['2.1', '2.2']);
});

test('the chain behind an item, then its age, order the batch as they order a single pick', () => {
  const v = view({ ready: [finished('2.1', 0, 0, 1), finished('2.2', 1, 3, 9), finished('2.3', 2, 1, 5)] });
  assert.deepEqual(names(nextMerges(v, 3)), ['2.2', '2.3', '2.1']);
});

test('a later pick that touches a file an earlier one touches waits for the next merge, and the next one that does not goes', () => {
  const v = view({ ready: [ready('2.1', 1, ['apps/a.js', 'apps/shared.js']), ready('2.2', 2, ['apps/shared.js']), ready('2.3', 3, ['apps/c.js'])] });
  assert.deepEqual(names(nextMerges(v, 3)), ['2.1', '2.3']);
});

test('the task lists are the exception: two items that tick the same tasks.md go in one batch', () => {
  const tasks = 'openspec/changes/billing/tasks.md';
  const v = view({ ready: [ready('2.1', 1, ['a.js', tasks]), ready('2.2', 2, ['b.js', tasks])] });
  assert.deepEqual(names(nextMerges(v, 2)), ['2.1', '2.2']);
});

test('a later pick passes the same checks: an item that waits for another, or for a folder a running item owns, is left out', () => {
  const running = [item('1.1', 0, { folders: ['packages/db'] })];
  const v = view({
    running,
    ready: [ready('2.1', 1, ['a.js']), ready('2.2', 2, ['packages/db/x.sql']), ready('2.3', 3, ['c.js'], { wait: { kind: 'order', after: 'atlas/billing/2.1' } }), ready('2.4', 4, ['d.js'], { wait: { kind: 'depends', after: 'atlas/billing/2.1' } }), ready('2.5', 5, ['e.js'])],
  });
  assert.deepEqual(names(nextMerges(v, 5)), ['2.1', '2.5']);
});

test('none while a merge is merging, whatever the batch, and an attempt with a row is never picked again', () => {
  const merging = { project: 'atlas', item: 'atlas/billing/1.1', attempt: 'atlas/billing/1.1/a1', life: { state: 'merging', startedAt: 1 } };
  assert.deepEqual(nextMerges(view({ merges: [merging], ready: [ready('2.1', 1), ready('2.2', 2)] }), 3), []);
  const red = { project: 'atlas', item: 'atlas/billing/2.1', attempt: 'atlas/billing/2.1/a1', life: { state: 'red', at: 3, output: 'x' } };
  assert.deepEqual(names(nextMerges(view({ merges: [red], ready: [ready('2.1', 1, ['a']), ready('2.2', 2, ['b'])] }), 3)), ['2.2']);
});

test('two attempts of one item are one candidate: the newest, once', () => {
  const older = { item: item('2.1', 1), attempt: done('2.1', 1), touched: [] };
  const newer = { item: item('2.1', 1), attempt: done('2.1', 2), touched: [] };
  assert.deepEqual(nextMerges(view({ ready: [older, newer] }), 3), [{ item: 'atlas/billing/2.1', attempt: 'atlas/billing/2.1/a2' }]);
});
