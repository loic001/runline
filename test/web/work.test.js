// The work of a fleet on the page (task 6.3): per machine its slots, items, leases and pace, per agent
// its item and attempt, where each merge is live, "limited by usage" by the estimate, and a coordinator
// that does not answer. The page is a witness: nothing here starts, stops or moves work.
import test from 'node:test';
import assert from 'node:assert/strict';
import { forecast } from '../../src/core/eta.js';
import { demoMachinesState } from '../../src/demo/index.js';
import { boardOf } from '../../src/web/model/board.js';
import { NO_FILTER } from '../../src/web/model/lanes.js';
import { machinesOf } from '../../src/web/model/machines.js';
import { summaryOf } from '../../src/web/model/overview.js';
import { workOf } from '../../src/web/model/work.js';
import { liveList } from '../../src/web/views/live.js';
import { machineList, machineView } from '../../src/web/views/machines.js';
import { summaryStrip } from '../../src/web/views/summary.js';
import { workList } from '../../src/web/views/work.js';
import { findAll, textOf } from './fake-dom.js';

const NOW = 1_800_000_000_000;
const calls = [];
const act = new Proxy({}, { get: (_, name) => (...args) => calls.push([name, ...args]) });

/** The demo with its fleet at work; `change` edits the work source before the page reads it. */
async function page(change = (work) => work, options = true) {
  const state = await demoMachinesState(NOW, NOW, { work: options });
  state.sources = state.sources.map((s) => (s.work ? { ...s, work: change(structuredClone(s.work)) } : s));
  const work = workOf(state);
  const board = boardOf(state);
  const machines = machinesOf(state, board.bars, work);
  return { state, work, board, machines, estimates: forecast(state, { now: NOW }) };
}
const { state, work, board, machines, estimates } = await page();
const byName = (name) => machines.list.find((m) => m.name === name);
const rowOf = (v, name) => textOf(findAll(v, (n) => n.tag === 'tr' && n.props.class?.startsWith('mrow') && textOf(n).includes(name)));
const witness = (v) => findAll(v, (n) => ['form', 'input', 'select', 'textarea'].includes(n.tag));
const VERBS = /\b(start|stop|move|drain|retry|pause|resume|hold|requeue|cancel|kill|place|run now)\b/i;

test('the model: the machines of the status by name, the accounts at half pace or less, never a machine without an account', () => {
  assert.deepEqual([work.answering, work.coordinator], [true, 'alpha']);
  assert.deepEqual([...work.machines.keys()], ['alpha', 'beta', 'laptop']);
  assert.deepEqual(work.limited.map((l) => [l.account, l.machines, l.pace.kind]), [['main', ['alpha', 'beta'], 'half']]);
  assert.match(work.limited[0].words, /^main is at half pace: 85 % of its week used$/);
  assert.equal(workOf({ ...state, sources: state.sources.filter((s) => !s.work) }), null, 'no work read: nothing is said of it');
  const stopped = { kind: 'paused', resetAt: NOW + 3_600_000 };
  const paused = workOf({ ...state, sources: state.sources.map((s) => (s.work ? { ...s, work: { ...s.work, machines: s.work.machines.map((m) => (m.account ? { ...m, pace: stopped } : m)) } } : s)) });
  assert.deepEqual(paused.limited.map((l) => [l.account, l.pace.kind, l.machines]), [['main', 'paused', ['alpha', 'beta']]]);
  assert.match(paused.limited[0].words, /^main is paused until \d\d:\d\d:\d\d$/);
  const none = { kind: 'none', percent: 100, window: 'week', resetAt: null };
  const out = workOf({ ...state, sources: state.sources.map((s) => (s.work ? { ...s, work: { ...s.work, machines: s.work.machines.map((m) => (m.account ? { ...m, pace: none } : m)) } } : s)) });
  assert.match(out.limited[0].words, /^main has no room left: 100 % of its week used$/);
  const free = workOf({ ...state, sources: state.sources.map((s) => (s.work ? { ...s, work: { ...s.work, machines: s.work.machines.map((m) => ({ ...m, pace: { kind: 'free' } })) } } : s)) });
  assert.deepEqual(free.limited, []);
});

test('each machine says its slots, its pace and who drained it, in its row', () => {
  const v = machineList({ machines, filter: NO_FILTER, now: NOW, act });
  assert.match(rowOf(v, 'alpha'), /1 of 3 slots.*half pace/s);
  assert.match(rowOf(v, 'beta'), /1 of 2 slots.*drained by maya.*half pace/s);
  assert.match(rowOf(v, 'laptop'), /shown only/);
  assert.match(textOf(v), /Work/, 'a column for it');
});

test('a machine opened says its slots, items, leases and pace', () => {
  const text = textOf(machineView({ machine: byName('beta'), notes: [], now: NOW, act, filter: NO_FILTER }));
  assert.match(text, /Slots\s+1 of 2 in use, none free/);
  assert.match(text, /Account\s+main/);
  assert.match(text, /Pace\s+half pace: 85 % of its week used/);
  assert.match(text, /Drained\s+by maya: its disk is nearly full/);
  assert.match(text, /Items\s+harbour\/harbour-map\/1\.1 Layers/);
  assert.match(text, /Leases\s+harbour\/harbour-map\/1\.1\/a2 until \d\d:\d\d:\d\d/);
  const laptop = textOf(machineView({ machine: byName('laptop'), notes: [], now: NOW, act, filter: NO_FILTER }));
  assert.match(laptop, /Slots\s+none: shown only/);
  assert.doesNotMatch(laptop, /Leases/);
});

test('the work: each open item with its state and why, each merged item with the stage it is live in', () => {
  const v = workList({ work, now: NOW });
  const text = textOf(v);
  assert.match(text, /Spring tide colours.*running on alpha, attempt 1/s);
  assert.match(text, /Layers.*running on beta, attempt 2, 1 failed try/s);
  assert.match(text, /Search.*ready.*the account is at its limit/s);
  assert.match(text, /Offline copy.*waiting, it waits for the item before it/s);
  assert.match(text, /Low water alert.*held/s);
  assert.match(text, /harbour\/tide-tables\/1\.2.*merged \d\d:\d\d.*live in development/s);
  assert.match(text, /harbour\/tide-tables\/1\.1.*live in production/s);
  assert.match(textOf(workList({ work: { ...work, merged: [{ item: 'harbour/x/1.1', at: NOW, live: null }] }, now: NOW })), /harbour\/x\/1\.1.*not live yet/s);
  assert.equal(workList({ work: null, now: NOW }), null);
});

test('each agent of the work says its item and attempt, and is on the machine where it runs', () => {
  const own = board.bars.filter((b) => b.agentId.startsWith('demo-work:'));
  assert.deepEqual(own.map((b) => [b.label, b.machine, b.attempt.doing]).sort(), [
    ['1.1 Layers', 'beta', 'Item harbour/harbour-map/1.1, attempt 2 on beta'],
    ['1.10 Spring tide colours', 'alpha', 'Item harbour/tide-tables/1.10, attempt 1 on alpha'],
  ]);
  const live = textOf(liveList({ live: board.live, now: NOW, status: 'live', act, many: true, machines: machines.list }));
  assert.match(live, /beta.*1\.1 Layers.*Item harbour\/harbour-map\/1\.1, attempt 2 on beta/s);
  assert.deepEqual(byName('beta').agents.map((b) => b.label).filter((l) => /Layers/.test(l)), ['1.1 Layers'], 'in the count of its machine');
});

test('the estimate says it is limited by usage when an account is at half pace, none or paused; not otherwise', () => {
  const sum = summaryOf({ est: estimates.all, board });
  const said = (limited) => textOf(summaryStrip({ summary: sum, now: NOW, act, limited }));
  assert.match(said(work.limited), /Finishes[\s\S]*limited by usage: main is at half pace/);
  assert.doesNotMatch(said([]), /limited by usage/);
  assert.doesNotMatch(said(undefined), /limited by usage/);
});

test('a status older than 60 seconds says the coordinator is not answering, and machines and agents stay as before', async () => {
  const stale = await page((w) => w, { age: 120_000 });
  const v = machineList({ machines: stale.machines, filter: NO_FILTER, now: NOW, act });
  assert.match(textOf(v), /The coordinator is not answering\. Its last status is from \d\d:\d\d:\d\d, 2 min ago\./);
  assert.deepEqual(stale.machines.list.map((m) => [m.name, m.look]), [['alpha', 'busy'], ['beta', 'ok'], ['laptop', 'unreachable']], 'the machines as before');
  assert.equal(stale.board.bars.filter((b) => !b.agentId.startsWith('demo-work:')).length, board.bars.filter((b) => !b.agentId.startsWith('demo-work:')).length, 'the agents as before');
  assert.equal(stale.board.live.filter((b) => b.agentId.startsWith('demo-work:')).length, 0, 'nobody of the work is at work');
  assert.equal(workList({ work: stale.work, now: NOW }), null, 'no list of work that nobody tells');
  assert.match(textOf(workList({ work: stale.work, now: NOW, alone: true })), /^Work\s+The coordinator is not answering/);
  assert.doesNotMatch(textOf(summaryStrip({ summary: summaryOf({ est: stale.estimates.all, board: stale.board }), now: NOW, act, limited: stale.work.limited })), /limited by usage/);
  // Never written: where fleet.yaml makes this machine the coordinator.
  const none = await page((w) => ({ ...w, answering: false, at: null }), { age: 120_000 });
  assert.match(textOf(machineList({ machines: none.machines, filter: NO_FILTER, now: NOW, act })), /The coordinator is not answering\. No status was written yet\./);
  // A source that cannot be read at all says it too.
  const broken = workOf({ ...state, sources: state.sources.map((s) => (s.work ? { ...s, status: 'error', error: 'status.json is not valid JSON' } : s)) });
  assert.equal(broken.answering, false);
  // Without a work source: not a word.
  const bare = machinesOf(state, board.bars, null);
  assert.doesNotMatch(textOf(machineList({ machines: bare, filter: NO_FILTER, now: NOW, act })), /coordinator|Work/);
});

test('the page is a witness: no control starts, stops or moves work, and nothing of the work is a form', () => {
  const views = [
    workList({ work, now: NOW }),
    machineList({ machines, filter: NO_FILTER, now: NOW, act }),
    machineView({ machine: byName('alpha'), notes: [], now: NOW, act, filter: NO_FILTER }),
    machineView({ machine: byName('beta'), notes: [], now: NOW, act, filter: NO_FILTER }),
    summaryStrip({ summary: summaryOf({ est: estimates.all, board }), now: NOW, act, limited: work.limited }),
  ];
  for (const v of views) {
    assert.deepEqual(witness(v), []);
    for (const b of findAll(v, (n) => n.tag === 'button')) assert.doesNotMatch(`${textOf(b)} ${b.props['aria-label'] ?? ''}`, VERBS, 'a button that acts');
  }
  assert.deepEqual(findAll(workList({ work, now: NOW }), (n) => n.tag === 'button' || n.props.onclick), [], 'the work is read, not clicked');
  // Every action the page can take is one of those it had before.
  assert.deepEqual(calls.filter(([name]) => VERBS.test(name)), []);
});

test('5.3: an item and a merge show what proved them in their details: each command, its code and time, and the lines of an open item', async () => {
  const rec = (command, code, ms, tail) => ({ command, code, ms, head: 'c'.repeat(40), tree: null, tail });
  const evidence = await page((w) => {
    w.items = w.items.map((i) => (i.title === 'Layers' ? { ...i, evidence: [rec('npm test -w db', 0, 41_000, 'db: 3 passing'), rec('npm run e2e', 1, 72_000, 'paging: 1 failing\nexpected 20 rows')] } : { ...i, evidence: [] }));
    w.merged = w.merged.map((m, i) => ({ ...m, evidence: i === 0 ? [rec('npm test', 0, 192_000)] : [] }));
    return w;
  });
  const v = workList({ work: evidence.work, now: NOW });
  const details = findAll(v, (n) => n.tag === 'details');
  assert.equal(details.length, 2, 'one for the item that ran something, one for the merge');
  const [item, merge] = details.map(textOf);
  assert.match(item, /tested: 1 of 2 red/);
  assert.match(item, /npm test -w db.*exit 0, 41 s/s);
  assert.match(item, /npm run e2e.*exit 1, 1 min.*paging: 1 failing\nexpected 20 rows/s);
  assert.match(merge, /tested: 1 command, green.*npm test.*exit 0, 3 min/s);
  assert.deepEqual(witness(v), [], 'still read only');
  assert.equal(findAll(workList({ work, now: NOW }), (n) => n.tag === 'details').length, 0, 'a status without evidence shows none');
});

test('5.3: the work adapter passes each item\'s and merge\'s evidence to the page, cleaned, and nothing else of it', async () => {
  const { workSnapshot } = await import('../../src/adapters/work.js');
  const { statusOf } = await import('../../src/work/core/status.js');
  const { rowsAt } = await import('../work/rows.js');
  const secret = `sk-live-${'a1B2c3D4e5F6g7H8i9J0k1L2'}`;
  const status = statusOf(rowsAt(NOW));
  status.items[0].evidence[0].tail = `connecting with ${secret}\nsuite of db: RED is refused`;
  const snap = workSnapshot(status, { now: () => NOW, root: '/srv' });
  assert.deepEqual(snap.work.items[0].evidence, [{ command: 'sh test.sh db', code: 1, ms: 4_000, tail: 'connecting with [hidden]\nsuite of db: RED is refused' }]);
  assert.deepEqual(snap.work.items[1].evidence, []);
  assert.deepEqual(snap.work.merged[0].evidence, [{ command: 'sh test.sh db', code: 0, ms: 41_000, tail: null }, { command: 'sh test.sh', code: 0, ms: 192_000, tail: null }]);
});
