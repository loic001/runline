import test from 'node:test';
import assert from 'node:assert/strict';
import { forecast } from '../../src/core/eta.js';
import { demoState } from '../../src/demo/index.js';
import { boardOf } from '../../src/web/model/board.js';
import { around, durationWords, estimatesOf, finishWords, paceWords } from '../../src/web/model/estimates.js';
import { inProject, knownProject, projectChoices } from '../../src/web/model/projects.js';
import { planRows } from '../../src/web/model/overview.js';
import { planTable, planView } from '../../src/web/views/plans.js';
import { finishLines, projectSwitch } from '../../src/web/views/projects.js';
import { findAll, textOf } from './fake-dom.js';

const NOW = 1_800_000_000_000;
const MIN = 60_000;
const demo = await demoState(NOW);
const calls = [];
const act = new Proxy({}, { get: (_, name) => (...args) => calls.push([name, ...args]) });

// The demo, its agents and plans in `harbour`, its commits and needs in `ferry`.
const ofProject = (x) => (x.id.startsWith('demo-git:') ? 'ferry' : 'harbour');
const two = {
  ...demo,
  ...Object.fromEntries(['runs', 'agents', 'plans', 'tasks', 'needs', 'events', 'sources'].map((kind) => [kind, demo[kind].map((x) => ({ ...x, project: ofProject(x) }))])),
};
const told = { list: [{ id: 'harbour', label: 'harbour' }, { id: 'ferry', label: 'ferry' }], people: [] };

test('a project keeps its own entries, and the attempts and stops of its agents', () => {
  const ferry = inProject(two, 'ferry');
  assert.deepEqual([ferry.agents.length, ferry.attempts.length, ferry.plans.length, ferry.interruptions.length], [0, 0, 0, 0]);
  assert.ok(ferry.events.length && ferry.needs.length);
  const harbour = inProject(two, 'harbour');
  assert.deepEqual([harbour.agents.length, harbour.attempts.length, harbour.plans.length], [demo.agents.length, demo.attempts.length, 3]);
  assert.equal(inProject(two, null), two);
  assert.deepEqual(boardOf(inProject(two, 'ferry')).live, []);
});

test('the switcher: all projects, then each, with counts; nothing for one folder', () => {
  const choices = projectChoices(told, two);
  // The demo has a source that cannot be read, in harbour: the count says it is not whole.
  assert.deepEqual(choices.map((c) => [c.id, c.label, c.working, c.open, c.unread]), [[null, 'All projects', 2, 7, 1], ['harbour', 'harbour', 2, 7, 1], ['ferry', 'ferry', 0, 0, 0]]);
  assert.deepEqual(projectChoices(null, demo), []);
  assert.equal(projectSwitch({ choices: [], chosen: null, act }), null);
  const view = projectSwitch({ choices, chosen: 'ferry', act });
  const buttons = findAll(view, (n) => n.tag === 'button');
  assert.deepEqual(buttons.map((b) => [textOf(b), b.props['aria-pressed']]), [['All projects 2 at work · 7 open · 1 source not read', 'false'], ['harbour 2 at work · 7 open · 1 source not read', 'false'], ['ferry 0 open', 'true']]);
  // A project whose plans were never read is not a project with nothing open.
  const unreadFerry = { ...two, sources: [...two.sources, { id: 'openspec-ferry', label: 'OpenSpec', status: 'error', error: 'no answer after 120 s', readAt: NOW, project: 'ferry' }] };
  assert.equal(textOf(findAll(projectSwitch({ choices: projectChoices(told, unreadFerry), chosen: null, act }), (n) => n.tag === 'button')[2]), 'ferry 0 open · 1 source not read');
  assert.equal(view.props['aria-label'], 'Projects');
  buttons[1].props.onclick();
  assert.deepEqual(calls.at(-1), ['project', 'harbour']);
  // A project the server does not read is all of them.
  assert.deepEqual([knownProject(told, 'ferry'), knownProject(told, 'gone'), knownProject(null, 'ferry')], ['ferry', null, null]);
});

test('a plan row says done/total, when it should end, and who it waits for; its project when several show', () => {
  const estimates = forecast(two, { now: NOW });
  const rows = planRows({ plans: two.plans, estimates: estimates.plans, state: two, board: boardOf(two) });
  const text = textOf(planTable({ rows, act, now: NOW, all: true, project: (id) => `project ${id}` }));
  assert.match(text, /Tide tables\s+project harbour\s+1 waits for a person\s+2\/5.*~\d\d:\d\d \(P90 \d\d:\d\d\)/s);
  assert.match(text, /Ferry times\s+project harbour\s+3\/3.*all done/s);
  const plan = demo.plans.find((p) => p.title === 'Tide tables');
  const drawer = textOf(planView({ plan, state: demo, board: boardOf(demo), act, est: estimates.plans.get(plan.id), now: NOW }));
  assert.match(drawer, /Waits for a person \(1\)\s+Low water alert\s+waits for a person: blocked in its lane file: needs a choice of sound and of hours/);
  assert.match(drawer, /in about 1 h \d+ min/);
});

test('the lines of the finish, and the panel that says how', () => {
  const estimates = forecast(two, { now: NOW });
  const view = finishLines({ lines: [{ key: 'harbour', label: 'harbour', est: estimates.projects.get('harbour') }], now: NOW });
  const text = textOf(view);
  assert.match(text, /harbour\s+5\/12 ·\s+finishes around/);
  assert.match(text, /1 task waits for a person, not counted/);
  assert.match(text, /How the finish is estimated.*first sign of the agent.*95th percentile.*wait for a person.*thousand runs.*Under 3, no estimate/s);
  assert.equal(finishLines({ lines: [], now: NOW }), null);
});

test('words: clock time, durations, pace; not enough data is said', () => {
  const est = { eta: { p50: 130 * MIN, p90: 250 * MIN, p50At: NOW + 130 * MIN, p90At: NOW + 250 * MIN, basedOn: 1, confidence: 'low' }, pace: { perHour: 4.25 }, lanes: 3 };
  assert.match(finishWords(est, NOW), /^finishes around \d\d:\d\d \(P90 \d\d:\d\d\) · based on 1 task · low$/);
  assert.equal(durationWords(est), 'in about 2 h 10 min, 4 h 10 min in 9 runs of 10');
  assert.equal(paceWords(est), '4.3 tasks an hour lately · 3 at work');
  assert.equal(paceWords({ ...est, pace: { perHour: 0 } }), 'no task ticked in 6 h · 3 at work');
  assert.equal(finishWords({ eta: null, says: 'not enough finished tasks yet' }, NOW), 'not enough finished tasks yet');
  assert.match(around(NOW + 3 * 24 * 60 * MIN, NOW), /^\w+ \d+ \d\d:\d\d$|^\d+ \w+ \d\d:\d\d$/);
  // a finish past midnight says so: a bare 00:58 at 23:30 reads as a time already gone
  const lateEvening = new Date(NOW).setHours(23, 30, 0, 0);
  assert.equal(around(lateEvening + 88 * MIN, lateEvening), 'tomorrow 00:58');
  assert.equal(around(lateEvening + 20 * MIN, lateEvening), '23:50');
  assert.match(around(lateEvening + 25 * 60 * MIN, lateEvening), /^\w+ \d+ \d\d:\d\d$|^\d+ \w+ \d\d:\d\d$/, 'two days on: its date');
  // Kept while the state and the minute stay.
  assert.equal(estimatesOf(two, NOW), estimatesOf(two, NOW + 1000));
  assert.notEqual(estimatesOf(two, NOW), estimatesOf({ ...two }, NOW));
});
