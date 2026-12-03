// The queue (part A, core/queue.js buildQueue) as the coordinator (part B) and the page read it.
import assert from 'node:assert/strict';
import { contract, deepFreeze } from './harness.js';
import { fakeBuildQueue } from '../fakes/cores.js';
import { tasksMd } from '../fakes/repo.js';
import { parseItemId } from '../../../src/work/core/types.js';

const IMPLEMENTATIONS = [
  ['fake', () => fakeBuildQueue],
  ['real', async () => (await import('../../../src/work/core/queue.js')).buildQueue],
];

const WORK = {
  version: 1, project: 'atlas', integration: 'integ/main',
  run: [{ change: 'billing', waits: [] }, { change: 'search', waits: [] }, { change: 'gone', waits: [] }],
  people: ['maya'], tests: { full: 'npm test', folders: {} }, owners: {}, numbered: {},
  agents: { rules: null, timeLimit: { ms: 7_200_000, written: '2h' }, attempts: 3 },
  guard: { removeEnv: [], blockHosts: [], protect: ['.runline/'] },
};
const INPUT = deepFreeze({
  work: WORK,
  tasks: {
    billing: tasksMd([['1. Store', ['1.1 Make the table', true], ['1.2 Fill the table', false], ['1.3 Index the table', false]], ['2. Read', ['2.1 Read the table', false]]]),
    search: tasksMd([['1. Index', ['1.1 Build the index', false]]]),
    gone: null,
  },
  active: [],
});
const OPEN = ['atlas/billing/1.2', 'atlas/billing/1.3', 'atlas/billing/2.1', 'atlas/search/1.1'];

contract('one item per open task of a listed change, none for a ticked task or an archived change', IMPLEMENTATIONS, (buildQueue) => {
  const queue = buildQueue(INPUT);
  assert.equal(queue.project, 'atlas');
  const named = [...queue.items.map((i) => i.id), ...queue.persons.map((p) => `atlas/${p.change}/${p.task}`)].sort();
  assert.deepEqual(named, OPEN, 'every open task is an item or waits for a person, once');
  for (const item of queue.items) {
    assert.deepEqual(parseItemId(item.id), { project: item.project, change: item.change, task: item.task });
    assert.ok(Array.isArray(item.folders) && Array.isArray(item.numbered));
  }
});

contract('items come in rank order, the first open task of the first change is ready, a wait names an item', IMPLEMENTATIONS, (buildQueue) => {
  const { items } = buildQueue(INPUT);
  assert.deepEqual(items.map((i) => i.rank), items.map((_, n) => n));
  assert.equal(items.find((i) => i.id === 'atlas/billing/1.2').wait, null);
  assert.equal(items.find((i) => i.id === 'atlas/billing/1.3').wait?.kind, 'order', '1.3 waits for 1.2');
  for (const { wait } of items) {
    if (!wait) continue;
    assert.ok(['order', 'depends', 'owner'].includes(wait.kind));
    assert.ok(parseItemId(wait.after ?? wait.busy), JSON.stringify(wait));
  }
});

contract('the same input gives the same queue, and the input is not changed', IMPLEMENTATIONS, (buildQueue) => {
  assert.deepEqual(buildQueue(INPUT), buildQueue(INPUT));
});
