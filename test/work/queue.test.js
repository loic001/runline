// The queue (tasks 2.1 to 2.4): items from tasks.md, tasks that wait for a person, order, owners.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readTasks, buildQueue } from '../../src/work/core/queue.js';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tasksMd } from './fakes/repo.js';

const workOf = (over = {}) => ({
  version: 1, project: 'atlas', integration: 'integ/main',
  run: [{ change: 'billing', waits: [] }], people: [], tests: { full: 'npm test', folders: {} },
  owners: {}, numbered: {},
  agents: { rules: null, timeLimit: { minutes: 120, written: '2h' }, attempts: 3 },
  guard: { removeEnv: [], blockHosts: [], protect: ['.runline/'] }, ...over,
});
const run = (...changes) => changes.map((change) => (typeof change === 'string' ? { change, waits: [] } : change));
const ids = (queue) => queue.items.map((i) => i.id);

// ---------------------------------------------------------------- 2.1

test('readTasks gives each numbered task with its group, title, heading and tick', () => {
  const text = tasksMd([['1. Store', ['1.1 Make the table', true], ['1.2 Fill the table', false]], ['2. Read', ['2.1 Read the table', false]]]);
  assert.deepEqual(readTasks(text, 'billing'), [
    { change: 'billing', task: '1.1', group: '1', title: 'Make the table', heading: '1. Store', done: true },
    { change: 'billing', task: '1.2', group: '1', title: 'Fill the table', heading: '1. Store', done: false },
    { change: 'billing', task: '2.1', group: '2', title: 'Read the table', heading: '2. Read', done: false },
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
  assert.deepEqual({ ...first }, { id: 'atlas/billing/1.1', project: 'atlas', change: 'billing', task: '1.1', group: '1', title: 'Make it', folders: [], numbered: [], rank: 0, wait: null });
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
