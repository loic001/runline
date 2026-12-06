// The queue (tasks 2.1 to 2.4): items from tasks.md, tasks that wait for a person, order, owners.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readTasks, buildQueue, personReason, foldersOverlap } from '../../src/work/core/queue.js';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tasksMd } from './fakes/repo.js';

const workOf = (over = {}) => ({
  version: 1, project: 'atlas', integration: 'integ/main',
  run: [{ change: 'billing', waits: [] }], people: [], tests: { full: 'npm test', folders: {} },
  owners: {}, numbered: {},
  agents: { rules: null, timeLimit: { ms: 7_200_000, written: '2h' }, attempts: 3 },
  guard: { removeEnv: [], blockHosts: [], protect: ['.runline/'] }, ...over,
});
const run = (...changes) => changes.map((change) => (typeof change === 'string' ? { change, waits: [] } : change));
const ids = (queue) => queue.items.map((i) => i.id);
const NO_TAGS = { agent: null, checks: [], research: false };

// ---------------------------------------------------------------- 2.1

test('readTasks gives each numbered task with its group, title, heading and tick', () => {
  const text = tasksMd([['1. Store', ['1.1 Make the table', true], ['1.2 Fill the table', false]], ['2. Read', ['2.1 Read the table', false]]]);
  assert.deepEqual(readTasks(text, 'billing'), [
    { change: 'billing', task: '1.1', group: '1', title: 'Make the table', heading: '1. Store', done: true, line: 5, tags: NO_TAGS },
    { change: 'billing', task: '1.2', group: '1', title: 'Fill the table', heading: '1. Store', done: false, line: 6, tags: NO_TAGS },
    { change: 'billing', task: '2.1', group: '2', title: 'Read the table', heading: '2. Read', done: false, line: 10, tags: NO_TAGS },
  ]);
});

test('readTasks skips lines that are not numbered tasks, and keeps the first of a repeated number', () => {
  const text = '# Tasks\n\nsome words\n\n## 1. A\n\n- [ ] no number here\n- [ ] 1.1 First\n- [x] 1.1 Again\n- [ ] 04.2 Zero in front\n  - [ ] 1.2. Nested, dot after\n';
  assert.deepEqual(readTasks(text, 'billing').map((t) => [t.task, t.title, t.done]), [['1.1', 'First', false], ['1.2', 'Nested, dot after', false]]);
});

test('one item per open task of a listed change, none for a ticked task, an archived change or an unlisted one', () => {
  const queue = buildQueue({
    work: workOf({ run: run('billing', 'gone') }),
    tasks: {
      billing: tasksMd([['1. Store', ['1.1 Make it', true], ['1.2 Fill it', false], ['1.3 Index it', false]]]),
      gone: null,
      unlisted: tasksMd([['1. X', ['1.1 Never', false]]]),
    },
    active: [],
  });
  assert.deepEqual(ids(queue), ['atlas/billing/1.2', 'atlas/billing/1.3']);
  assert.deepEqual(queue.persons, []);
  assert.deepEqual(queue.refused, []);
  assert.equal(queue.project, 'atlas');
});

test('an item carries its change, task, group, title and rank; the tick seen after a merge removes it', () => {
  const before = { work: workOf(), tasks: { billing: tasksMd([['1. S', ['1.1 Make it', false], ['1.2 Fill it', false]]]) }, active: [] };
  const [first] = buildQueue(before).items;
  assert.deepEqual({ ...first }, { id: 'atlas/billing/1.1', project: 'atlas', change: 'billing', task: '1.1', group: '1', title: 'Make it', folders: [], numbered: [], rank: 0, behind: 1, agent: 'default', checks: [], research: false, wait: null });
  const after = { ...before, tasks: { billing: tasksMd([['1. S', ['1.1 Make it', true], ['1.2 Fill it', false]]]) } };
  assert.deepEqual(ids(buildQueue(after)), ['atlas/billing/1.2']);
  assert.equal(buildQueue(after).items[0].wait, null, 'with the task before ticked, it no longer waits');
});

test('buildQueue gives the same queue twice and changes nothing of its input', () => {
  const input = { work: workOf(), tasks: { billing: tasksMd([['1. S', ['1.1 Make it', false]]]) }, active: [] };
  const frozen = JSON.stringify(input);
  assert.deepEqual(buildQueue(input), buildQueue(input));
  assert.equal(JSON.stringify(input), frozen);
});

test('a fixture store: ticked, archived and unlisted changes give nothing, a fully ticked change gives nothing', () => {
  const store = join(import.meta.dirname, '../fixtures/work-queue/atlas/openspec/changes');
  const read = (change) => (existsSync(join(store, change, 'tasks.md')) ? readFileSync(join(store, change, 'tasks.md'), 'utf8') : null);
  const queue = buildQueue({
    work: workOf({ run: run('billing', 'reports', 'old') }),
    tasks: { billing: read('billing'), reports: read('reports'), old: read('old'), search: read('search') },
    active: [],
  });
  assert.deepEqual(ids(queue), ['atlas/billing/1.2', 'atlas/billing/1.3', 'atlas/billing/2.1', 'atlas/billing/2.2']);
});

// ---------------------------------------------------------------- 2.2

const task = (over) => ({ change: 'search', task: '2.1', group: '2', title: 'Tune the weights', heading: '2. Tune', done: false, ...over });

test('personReason: a heading ending "(a person)", a person of the list named in the task, a block the project marks', () => {
  assert.equal(personReason(task({ heading: '2. Review (a person)' }), []), 'its group is for a person: "2. Review (a person)"');
  assert.equal(personReason(task({ heading: '2. Review (A Person)  ' }), []) !== null, true);
  assert.equal(personReason(task({ title: 'Ask maya to confirm the date' }), ['maya', 'sam']), 'names maya');
  assert.equal(personReason(task({ title: 'Ask Maya to confirm the date' }), ['maya']), 'names maya', 'case does not matter');
  assert.equal(personReason(task({ title: 'Wait for the vendor [blocked: contract not signed]' }), []), 'blocked: contract not signed');
  assert.equal(personReason(task({ title: 'Tune the weights' }), ['maya']), null);
});

test('personReason does not take a name inside another word, and a heading that merely mentions a person', () => {
  assert.equal(personReason(task({ title: 'Move the mayabook to samsung' }), ['maya', 'sam']), null);
  assert.equal(personReason(task({ title: 'Samples of the report' }), ['sam']), null);
  assert.equal(personReason(task({ heading: '2. A person reviews it later' }), []), null, 'only the ending counts');
});

test('a task for a person is listed apart with its reason and is not an item; the tasks after it do not wait for it', () => {
  const input = {
    work: workOf({ run: run('search'), people: ['maya'], owners: { search: { 1: ['src/index'], 2: ['src/rank'], 3: ['src/launch'] } } }),
    tasks: { search: readFileSync(join(import.meta.dirname, '../fixtures/work-queue/atlas/openspec/changes/search/tasks.md'), 'utf8') },
    active: [],
  };
  const queue = buildQueue(input);
  assert.deepEqual(queue.persons.map((p) => [p.change, p.task, p.reason]), [
    ['search', '2.1', 'its group is for a person: "2. Review (a person)"'],
    ['search', '2.2', 'its group is for a person: "2. Review (a person)"'],
    ['search', '3.1', 'names maya'],
  ]);
  assert.equal(queue.persons[0].title, 'Check the ranking by hand');
  assert.deepEqual(ids(queue), ['atlas/search/1.1', 'atlas/search/3.2']);
  // 2026-12-06: a line held by a task for a person stalled a whole project for a day; the line goes on without it.
  assert.equal(queue.items[1].wait, null, 'the task after a task for a person does not wait for it');
});

test('answered: once the person ticks it or the block is removed, the tasks after it come back as ready items', () => {
  const tasks = (ticked, extra = '') => ({ billing: tasksMd([['1. A', ['1.1 First', false]], ['2. Check (a person)', ['2.1 Look at it', ticked]], ['3. B', ['3.1 After' + extra, false]]]) });
  const state = (text) => buildQueue({ work: workOf(), tasks: text, active: [] });
  const waiting = state(tasks(false));
  assert.equal(waiting.persons.length, 1);
  assert.equal(waiting.items.find((i) => i.task === '3.1').wait?.kind, 'order', '3.1 waits for 1.1 of its line, not for the person');
  assert.deepEqual(state({ billing: tasksMd([['1. A', ['1.1 First', true]], ['3. B', ['3.1 After [blocked: the vendor]', false], ['3.2 Next', false], ['3.3 Last', false]]]) }).items.map((i) => [i.task, i.wait?.after ?? null]),
    [['3.2', null], ['3.3', 'atlas/billing/3.2']], 'a blocked task is stepped over, the rest of its line keeps its order');
  const answered = state(tasks(true));
  assert.deepEqual(answered.persons, []);
  assert.deepEqual(answered.items.map((i) => i.task), ['1.1', '3.1']);
  assert.equal(state({ billing: tasksMd([['1. A', ['1.1 First', true]], ['3. B', ['3.1 After [blocked: waiting for the vendor]', false], ['3.2 Next', false]]]) }).persons.length, 1);
  assert.equal(state({ billing: tasksMd([['1. A', ['1.1 First', true]], ['3. B', ['3.1 After', false], ['3.2 Next', false]]]) }).persons.length, 0, 'block removed');
});

// ---------------------------------------------------------------- 2.3

const open = (...titles) => tasksMd([['1. A', ...titles.map((t) => [t, false])]]);
const waitOf = (queue, id) => queue.items.find((i) => i.id === id)?.wait;

test('default order: 2.3 waits for 2.2 until it is ticked, and ranks follow run order then task order', () => {
  const queue = buildQueue({ work: workOf(), tasks: { billing: tasksMd([['1. A', ['1.1 One', true]], ['2. B', ['2.1 Two', true], ['2.2 Three', false], ['2.3 Four', false]]]) }, active: [] });
  assert.equal(waitOf(queue, 'atlas/billing/2.2'), null);
  assert.deepEqual(waitOf(queue, 'atlas/billing/2.3'), { kind: 'order', after: 'atlas/billing/2.2' });
  assert.deepEqual(queue.items.map((i) => i.rank), [0, 1]);
});

test('an unlisted order in the file does not matter: tasks are ordered by their numbers', () => {
  const queue = buildQueue({ work: workOf(), tasks: { billing: tasksMd([['1. A', ['1.10 Ten', false], ['1.2 Two', false], ['1.9 Nine', false]]]) }, active: [] });
  assert.deepEqual(ids(queue), ['atlas/billing/1.2', 'atlas/billing/1.9', 'atlas/billing/1.10']);
  assert.deepEqual(waitOf(queue, 'atlas/billing/1.10'), { kind: 'order', after: 'atlas/billing/1.9' });
});

test('independent groups: the groups owners lists for a change run together, each keeping its own order', () => {
  const work = workOf({ run: run('billing'), owners: { billing: { 3: ['packages/api'], 4: ['packages/web'] } } });
  const queue = buildQueue({ work, tasks: { billing: tasksMd([['3. Api', ['3.1 A one', false], ['3.2 A two', false]], ['4. Web', ['4.1 W one', false], ['4.2 W two', false]]]) }, active: [] });
  assert.equal(waitOf(queue, 'atlas/billing/3.1'), null);
  assert.equal(waitOf(queue, 'atlas/billing/4.1'), null, 'the first open task of each group can run at once');
  assert.deepEqual(waitOf(queue, 'atlas/billing/3.2'), { kind: 'order', after: 'atlas/billing/3.1' });
  assert.deepEqual(waitOf(queue, 'atlas/billing/4.2'), { kind: 'order', after: 'atlas/billing/4.1' });
});

test('a change that owners does not name is one line of work, task after task, across its groups', () => {
  const work = workOf({ run: run('billing', 'search'), owners: { search: { 1: ['src/a'] } } });
  const queue = buildQueue({ work, tasks: { billing: tasksMd([['1. A', ['1.1 One', false]], ['2. B', ['2.1 Two', false]]]), search: open('1.1 S') }, active: [] });
  assert.deepEqual(waitOf(queue, 'atlas/billing/2.1'), { kind: 'order', after: 'atlas/billing/1.1' });
  assert.equal(waitOf(queue, 'atlas/search/1.1'), null, 'another change does not wait by default');
});

test('cross-change dependency: search 4.2 waits for billing 2.4 until it is ticked or its change is archived', () => {
  const work = workOf({ run: [{ change: 'billing', waits: [] }, { change: 'search', waits: [{ task: '4.2', after: { change: 'billing', task: '2.4' } }] }] });
  const search = tasksMd([['4. S', ['4.2 Needs billing', false]]]);
  const state = (billing) => buildQueue({ work, tasks: { billing, search }, active: [] });
  assert.deepEqual(waitOf(state(tasksMd([['2. B', ['2.4 Billing', false]]])), 'atlas/search/4.2'), { kind: 'depends', after: 'atlas/billing/2.4' });
  assert.equal(waitOf(state(tasksMd([['2. B', ['2.4 Billing', true]]])), 'atlas/search/4.2'), null);
  assert.equal(waitOf(state(null), 'atlas/search/4.2'), null, 'an archived change is done');
});

test('a task that waits for two tasks of other changes waits for each until both are ticked', () => {
  const work = workOf({ run: [{ change: 'billing', waits: [] }, { change: 'search', waits: [] }, { change: 'web', waits: [{ task: '1.2', after: { change: 'billing', task: '2.4' } }, { task: '1.2', after: { change: 'search', task: '1.1' } }] }] });
  const web = tasksMd([['1. W', ['1.2 Needs both', false]]]);
  const state = (billingDone, searchDone) => buildQueue({ work, tasks: { billing: tasksMd([['2. B', ['2.4 Billing', billingDone]]]), search: tasksMd([['1. S', ['1.1 Search', searchDone]]]), web }, active: [] });
  assert.deepEqual(waitOf(state(false, false), 'atlas/web/1.2'), { kind: 'depends', after: 'atlas/billing/2.4' });
  assert.deepEqual(waitOf(state(true, false), 'atlas/web/1.2'), { kind: 'depends', after: 'atlas/search/1.1' });
  assert.deepEqual(waitOf(state(false, true), 'atlas/web/1.2'), { kind: 'depends', after: 'atlas/billing/2.4' });
  assert.equal(waitOf(state(true, true), 'atlas/web/1.2'), null);
});

test('a dependency on a task for a person waits for the person', () => {
  const work = workOf({ run: [{ change: 'billing', waits: [] }, { change: 'search', waits: [{ task: '1.1', after: { change: 'billing', task: '1.1' } }] }] });
  const queue = buildQueue({ work, tasks: { billing: tasksMd([['1. A (a person)', ['1.1 Decide', false]]]), search: open('1.1 S') }, active: [] });
  assert.deepEqual(waitOf(queue, 'atlas/search/1.1'), { kind: 'depends', after: 'atlas/billing/1.1' });
});

test('B 4.2 waits for A 2.4 even when A 2.4 is itself waiting for 2.3', () => {
  const work = workOf({ run: [{ change: 'a', waits: [] }, { change: 'b', waits: [{ task: '4.2', after: { change: 'a', task: '2.4' } }] }] });
  const queue = buildQueue({ work, tasks: { a: tasksMd([['2. A', ['2.3 x', false], ['2.4 y', false]]]), b: tasksMd([['4. B', ['4.2 z', false]]]) }, active: [] });
  assert.deepEqual(waitOf(queue, 'atlas/b/4.2'), { kind: 'depends', after: 'atlas/a/2.4' });
});

// ---------------------------------------------------------------- 2.4

test('foldersOverlap: a folder holds what is below it, spellings do not matter, only whole names count', () => {
  assert.equal(foldersOverlap(['packages/db'], ['packages/db']), 'packages/db');
  assert.equal(foldersOverlap(['packages/db'], ['./packages/db/']), 'packages/db');
  assert.equal(foldersOverlap(['packages'], ['apps', 'packages/db']), 'packages/db', 'the deeper of the two is the contested one');
  assert.equal(foldersOverlap(['packages/db/migrations'], ['packages/db']), 'packages/db/migrations');
  assert.equal(foldersOverlap(['packages/db'], ['packages/database']), null);
  assert.equal(foldersOverlap(['packages/db'], ['apps/api']), null);
  assert.equal(foldersOverlap([], ['apps/api']), null);
  assert.equal(foldersOverlap(['.'], ['apps/api']), 'apps/api', 'the root holds everything');
});

const OWNED = workOf({
  run: run('billing', 'search'),
  owners: { billing: { 2: ['packages/db', 'apps/api/src/billing'], 3: ['apps/web'] }, search: { 1: ['packages/db/migrations'] } },
  numbered: { migrations: { folder: 'packages/db/migrations', name: 'NNNN_*.sql' }, docs: { folder: 'docs/adr', name: 'NNNN-*.md' } },
});
const OWNED_TASKS = {
  billing: tasksMd([['2. Db', ['2.1 Add a table', false]], ['3. Web', ['3.1 Show it', false]]]),
  search: tasksMd([['1. Index', ['1.1 Index it', false]]]),
};
const itemOf = (queue, id) => queue.items.find((i) => i.id === id);

test('an item gets the folders its group owns and the numbered resources inside them', () => {
  const queue = buildQueue({ work: OWNED, tasks: OWNED_TASKS, active: [] });
  assert.deepEqual(itemOf(queue, 'atlas/billing/2.1').folders, ['packages/db', 'apps/api/src/billing']);
  assert.deepEqual(itemOf(queue, 'atlas/billing/2.1').numbered, ['migrations'], 'a folder above a numbered folder holds it');
  assert.deepEqual(itemOf(queue, 'atlas/search/1.1').numbered, ['migrations']);
  assert.deepEqual(itemOf(queue, 'atlas/billing/3.1').folders, ['apps/web']);
  assert.deepEqual(itemOf(queue, 'atlas/billing/3.1').numbered, []);
});

test('two items owning packages/db never run together: the later one waits for the one that runs or waits to merge', () => {
  const queue = buildQueue({ work: OWNED, tasks: OWNED_TASKS, active: ['atlas/billing/2.1'] });
  assert.deepEqual(itemOf(queue, 'atlas/search/1.1').wait, { kind: 'owner', busy: 'atlas/billing/2.1', folder: 'packages/db/migrations' });
  assert.equal(itemOf(queue, 'atlas/billing/3.1').wait, null, 'another folder is free');
  assert.equal(itemOf(queue, 'atlas/billing/2.1').wait, null, 'an active item does not wait for itself');
  assert.equal(itemOf(buildQueue({ work: OWNED, tasks: OWNED_TASKS, active: [] }), 'atlas/search/1.1').wait, null, 'nothing active: free');
});

test('an item active in a task now ticked still holds its folders until it leaves the active list', () => {
  const ticked = { ...OWNED_TASKS, billing: tasksMd([['2. Db', ['2.1 Add a table', true]], ['3. Web', ['3.1 Show it', false]]]) };
  const queue = buildQueue({ work: OWNED, tasks: ticked, active: ['atlas/billing/2.1'] });
  assert.equal(itemOf(queue, 'atlas/search/1.1').wait?.busy, 'atlas/billing/2.1');
});

test('an order wait is reported before an owner wait', () => {
  const tasks = { ...OWNED_TASKS, search: tasksMd([['1. Index', ['1.0 First', false], ['1.1 Index it', false]]]) };
  const queue = buildQueue({ work: OWNED, tasks, active: ['atlas/billing/2.1'] });
  assert.equal(itemOf(queue, 'atlas/search/1.1').wait.kind, 'order');
  assert.equal(itemOf(queue, 'atlas/search/1.0').wait.kind, 'owner');
});

test('a change with a group that has an open task and no owner runs as one line, with a warning naming the groups, never refused', () => {
  // 2026-12-06: refusing the whole change for one missing owner stalled applicant-status for a day, unseen.
  const work = workOf({ run: run('billing', 'search'), owners: { billing: { 2: ['packages/db'] } } });
  const tasks = { billing: tasksMd([['2. Db', ['2.1 A', false]], ['3. Web', ['3.1 B', false]], ['5. Docs', ['5.1 C', false]]]), search: open('1.1 Index it') };
  const queue = buildQueue({ work, tasks, active: [] });
  assert.deepEqual(queue.refused, []);
  assert.deepEqual(queue.warned, [{ change: 'billing', reason: 'groups 3 and 5 have no owner in owners.billing: the change runs as one line' }]);
  assert.deepEqual(ids(queue).sort(), ['atlas/billing/2.1', 'atlas/billing/3.1', 'atlas/billing/5.1', 'atlas/search/1.1']);
  assert.deepEqual(waitOf(queue, 'atlas/billing/3.1'), { kind: 'order', after: 'atlas/billing/2.1' });
  assert.deepEqual(waitOf(queue, 'atlas/billing/5.1'), { kind: 'order', after: 'atlas/billing/3.1' });
  assert.deepEqual(itemOf(queue, 'atlas/billing/2.1').folders, ['packages/db'], 'an owned group keeps its folders');
  const one = buildQueue({ work, tasks: { ...tasks, billing: tasksMd([['2. Db', ['2.1 A', true]], ['3. Web', ['3.1 B', false]]]) }, active: [] });
  assert.equal(one.warned[0].reason, 'group 3 has no owner in owners.billing: the change runs as one line');
});

test('a group whose tasks are all ticked needs no owner, and a change owners does not name needs none', () => {
  const work = workOf({ run: run('billing', 'search'), owners: { billing: { 2: ['packages/db'] } } });
  const tasks = { billing: tasksMd([['2. Db', ['2.1 A', false]], ['3. Web', ['3.1 B', true]]]), search: open('1.1 Index it') };
  assert.deepEqual(buildQueue({ work, tasks, active: [] }).refused, []);
  assert.deepEqual(buildQueue({ work, tasks, active: [] }).warned, []);
});

// ---------------------------------------------------------------- the critical chain first

const behindOf = (queue) => Object.fromEntries(queue.items.map((i) => [i.id.replace('atlas/', ''), i.behind]));

test('behind counts the longest chain of open tasks that wait on an item, through the order of a line and across changes', () => {
  // billing is one line: 1.1, 1.2, 2.1. search 1.1 waits for billing 1.2, and search 1.2 follows search 1.1 in its group.
  const work = workOf({
    run: [{ change: 'billing', waits: [] }, { change: 'search', waits: [{ task: '1.1', after: { change: 'billing', task: '1.2' } }] }],
    owners: { search: { 1: ['src/index'], 2: ['src/show'] } },
  });
  const tasks = {
    billing: tasksMd([['1. A', ['1.1 One', false], ['1.2 Two', false]], ['2. B', ['2.1 Three', false]]]),
    search: tasksMd([['1. Index', ['1.1 Index', false], ['1.2 Rank', false]], ['2. Show', ['2.1 Show', false]]]),
  };
  const queue = buildQueue({ work, tasks, active: [] });
  assert.deepEqual(behindOf(queue), {
    'billing/1.1': 3, 'billing/1.2': 2, 'search/1.1': 1, 'billing/2.1': 0, 'search/1.2': 0, 'search/2.1': 0,
  });
  assert.deepEqual(ids(queue), ['atlas/billing/1.1', 'atlas/billing/1.2', 'atlas/search/1.1', 'atlas/billing/2.1', 'atlas/search/1.2', 'atlas/search/2.1'],
    'the longest chain behind first, then the order the plan is written in');
  assert.deepEqual(queue.items.map((i) => i.rank), [0, 1, 2, 3, 4, 5]);
});

test('a task for a person is out of its line, ticked or not: it adds nothing to the chain behind an item', () => {
  const work = workOf({ run: [{ change: 'billing', waits: [] }, { change: 'search', waits: [] }], owners: { search: { 1: ['a'], 2: ['b'] } } });
  const tasks = (ticked) => ({
    billing: tasksMd([['1. A', ['1.1 One', false]], ['2. Check (a person)', ['2.1 Look', ticked]], ['3. B', ['3.1 After', false]]]),
    search: tasksMd([['1. S', ['1.1 Short', false]], ['2. T', ['2.1 Shorter', false]]]),
  });
  assert.deepEqual(behindOf(buildQueue({ work, tasks: tasks(false), active: [] }))['billing/1.1'], 1);
  assert.deepEqual(behindOf(buildQueue({ work, tasks: tasks(true), active: [] }))['billing/1.1'], 1);
});

test('two items that want one folder: the one with more behind it ranks first, whatever the order the plan is written in', () => {
  // group 3's folder lies inside group 1's: the two never run together (the demo's service-surface 3.2 and group 1)
  const work = workOf({ run: run('service'), owners: { service: { 1: ['packages/api'], 3: ['packages/api/src/routes/meta'] } } });
  const tasks = { service: tasksMd([['1. Api', ['1.3 Bookings', false], ['1.4 Cancel', false]], ['3. Meta', ['3.2 Stats', false]]]) };
  const queue = buildQueue({ work, tasks, active: [] });
  assert.deepEqual(ids(queue), ['atlas/service/1.3', 'atlas/service/1.4', 'atlas/service/3.2'], 'one task behind 1.3; 1.4 and 3.2 tie and keep the written order');
  const reversed = workOf({ run: run('service'), owners: { service: { 1: ['packages/api/src/routes/meta'], 3: ['packages/api'] } } });
  const flipped = { service: tasksMd([['1. Meta', ['1.2 Stats', false]], ['3. Api', ['3.3 Bookings', false], ['3.4 Cancel', false]]]) };
  assert.equal(buildQueue({ work: reversed, tasks: flipped, active: [] }).items[0].id, 'atlas/service/3.3', 'written later, ranked first: one task waits behind it');
});

// ---------------------------------------------------------------- tags (runline-runners 1.3)

const DESIGN_TASKS = `# Tasks

## 1. Client [agent: codegen]

- [ ] 1.1 Generate the client from the schema

## 2. Invoices page [agent: quick]

- [ ] 2.1 Show the invoices, and verify the list is paged [check: e2e]
  - Note: the table of the design.
- [ ] 2.2 Find which totals the old page rounds, and write them down [research]
  - Note: 2.3 reads it.
- [ ] 2.3 Round the totals as the old page did [agent: careful] [check: types]

## 3. Wording (a person) [agent: quick]

- [ ] 3.1 Choose the words of the invoice
`;
const AGENTS = {
  tests: { full: 'npm test', folders: {}, named: { e2e: 'npm run e2e', types: 'npm run typecheck' } },
  agents: {
    rules: null, timeLimit: { ms: 7_200_000, written: '2h' }, attempts: 3, command: null,
    use: {
      careful: { name: 'careful', runner: 'claude', model: 'opus', effort: 'high', command: null },
      quick: { name: 'quick', runner: 'codex', model: 'gpt-5-codex', effort: 'low', command: null },
      codegen: { name: 'codegen', runner: 'script', model: null, effort: null, command: 'npm run db:generate' },
    },
    default: 'careful', review: 'careful',
  },
  owners: { billing: { 1: ['packages/db'], 2: ['apps/web/src/billing'], 3: ['docs'] } },
};

test('1.3: tags at the end of a heading or a task line are read and taken off the titles', () => {
  const tasks = readTasks(DESIGN_TASKS, 'billing');
  assert.deepEqual(tasks.map((t) => [t.task, t.title, t.heading, t.line, t.tags]), [
    ['1.1', 'Generate the client from the schema', '1. Client', 5, { agent: 'codegen', checks: [], research: false }],
    ['2.1', 'Show the invoices, and verify the list is paged', '2. Invoices page', 9, { agent: 'quick', checks: ['e2e'], research: false }],
    ['2.2', 'Find which totals the old page rounds, and write them down', '2. Invoices page', 11, { agent: 'quick', checks: [], research: true }],
    ['2.3', 'Round the totals as the old page did', '2. Invoices page', 13, { agent: 'careful', checks: ['types'], research: false }],
    ['3.1', 'Choose the words of the invoice', '3. Wording (a person)', 17, { agent: 'quick', checks: [], research: false }],
  ]);
  const one = readTasks('## 4. Both [check: e2e] [research]\n\n- [ ] 4.1 Read and check [check: types, e2e]  \n- [ ] 4.2 Words [not a tag] in a [title]\n', 'billing');
  assert.deepEqual(one.map((t) => [t.title, t.heading, t.tags]), [
    ['Read and check', '4. Both', { agent: null, checks: ['e2e', 'types'], research: true }],
    ['Words [not a tag] in a [title]', '4. Both', { agent: null, checks: ['e2e'], research: true }],
  ]);
});

test('1.3: each task gets its agent, its checks and its research flag; a person heading still waits; the default runs a task that names none', () => {
  const queue = buildQueue({ work: workOf(AGENTS), tasks: { billing: DESIGN_TASKS } });
  const by = Object.fromEntries(queue.items.map((i) => [i.task, [i.title, i.agent, i.checks, i.research]]));
  assert.deepEqual(by, {
    1.1: ['Generate the client from the schema', 'codegen', [], false],
    2.1: ['Show the invoices, and verify the list is paged', 'quick', ['e2e'], false],
    2.2: ['Find which totals the old page rounds, and write them down', 'quick', [], true],
    2.3: ['Round the totals as the old page did', 'careful', ['types'], false],
  });
  assert.deepEqual(queue.persons.map((p) => [p.task, p.title]), [['3.1', 'Choose the words of the invoice']], '(a person) before a tag still waits');
  const plain = buildQueue({ work: workOf(), tasks: { billing: tasksMd([['1. Store', ['1.1 Make the table', false]]]) } });
  assert.deepEqual([plain.items[0].agent, plain.items[0].checks, plain.items[0].research], ['default', [], false]);
});

test('1.3: an unknown agent or check, or research on a script, makes only that task wait for a person, with its line', () => {
  const text = `## 1. Client

- [ ] 1.1 Make the client [agent: careless]
- [ ] 1.2 Check the client [check: e2e, lint]
- [ ] 1.3 Study the client [agent: codegen] [research]
- [ ] 1.4 Ship the client
`;
  const queue = buildQueue({ work: workOf({ ...AGENTS, owners: {} }), tasks: { billing: text } });
  assert.deepEqual(queue.persons.map((p) => [p.task, p.line, p.reason]), [
    ['1.1', 3, 'names the agent careless, which agents.use does not declare: openspec/changes/billing/tasks.md:3'],
    ['1.2', 4, 'names the check lint, which tests.named does not declare: openspec/changes/billing/tasks.md:4'],
    ['1.3', 5, 'is research on codegen, a script agent: a script cannot answer in words: openspec/changes/billing/tasks.md:5'],
  ]);
  assert.deepEqual(queue.items.map((i) => [i.task, i.wait?.kind ?? null]), [['1.4', null]], 'the other tasks of the change are still items, and do not wait for those');
});
