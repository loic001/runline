// ctl rules (part D, core/ctl-rules.js; part E's verbs in core/release.js): one table of verbs,
// one decision per request, pure.
import test from 'node:test';
import assert from 'node:assert/strict';
import { contract, deepFreeze } from './harness.js';
import { fakeDecide } from '../fakes/cores.js';
import { VERBS } from '../../../src/work/core/ctl-rules.js';

const IMPLEMENTATIONS = [
  ['fake', () => fakeDecide],
  ['real', async () => (await import('../../../src/work/core/ctl-rules.js')).decide],
];
const VIEW = deepFreeze({
  now: 50, projects: [{ project: 'atlas', people: ['maya', 'sam'], stages: [], forbids: [] }],
  items: [{ id: 'atlas/billing/2.2', project: 'atlas', change: 'billing', task: '2.2', group: '2', title: 'Fill the table', folders: [], numbered: [], rank: 0, wait: null }],
  controls: [], machines: [], stageRuns: [], approvals: [], log: [],
});
const request = (verb, args, caller = { kind: 'person', name: 'maya' }) => deepFreeze({ seq: 1, at: 40, caller, verb, args, life: { state: 'pending' } });

test('every verb of the plan is in the one table, with its words, its arguments and whether it acts', () => {
  assert.deepEqual(Object.keys(VERBS).sort(), ['approve', 'drain', 'hold', 'items', 'log', 'pause', 'refuse', 'repair', 'resume', 'retry', 'status', 'unpause']);
  for (const [name, verb] of Object.entries(VERBS)) {
    assert.equal(typeof verb.about, 'string', name);
    assert.ok(Array.isArray(verb.args), name);
    assert.equal(typeof verb.acts, 'boolean', name);
    assert.equal(typeof verb.decide, 'function', name);
  }
  assert.deepEqual(Object.entries(VERBS).filter(([, v]) => !v.acts).map(([n]) => n).sort(), ['items', 'log', 'status']);
});

contract('a person holds an item: one control effect, and the same request decides the same', IMPLEMENTATIONS, (decide) => {
  const got = decide(request('hold', { item: 'atlas/billing/2.2' }), VIEW);
  assert.equal(got.ok, true, got.rule);
  assert.deepEqual(got.effects.map((e) => [e.kind, e.control?.item, e.control?.kind]), [['control', 'atlas/billing/2.2', 'hold']]);
  assert.deepEqual(decide(request('hold', { item: 'atlas/billing/2.2' }), VIEW), got);
});

contract('an attempt never acts, and a verb that is not known is refused with words', IMPLEMENTATIONS, (decide) => {
  for (const verb of ['hold', 'retry', 'approve', 'drain']) {
    const got = decide(request(verb, { item: 'atlas/billing/2.2' }, { kind: 'attempt', attempt: 'atlas/billing/2.2/a1' }), VIEW);
    assert.equal(got.ok, false, verb);
    assert.equal(typeof got.rule, 'string');
  }
  assert.equal(decide(request('deploy', {}), VIEW).ok, false);
});
