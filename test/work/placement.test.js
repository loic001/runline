// Placement (tasks 3.4 to 3.6): headroom, which machine takes a run, drains and leases.
// Pure: a view in, decisions out. The page's next machine reads the same headroom.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fleetLimits, headroom, leaseOf, place, whyNotStarted } from '../../src/work/core/placement.js';
import { nextMachine, readMetrics } from '../../src/core/machines.js';
import { LEASE_MS } from '../../src/work/core/types.js';
import { ORDERS } from './fakes/messages.js';
import { buildQueue } from '../../src/work/core/queue.js';

const GB = 1e9;
const NOW = 50_000_000;
const MEASURED = { loadPerAttempt: 1.8, memoryPerAttempt: GB };
const metrics = ({ cores = 32, load = 2, ram = 64, free = 60, disk = 0.8, pressure = 'normal' } = {}) => readMetrics({
  cores, load: [load, load, load], ram: { total: ram * GB, available: free * GB, pressure }, disk: { total: 1000, available: 1000 * disk },
});
const room = (more) => headroom({ slots: 4, running: 0, limits: null, metrics: metrics(), measured: MEASURED, pace: { kind: 'free' }, drained: false, away: false, reachable: true, ...more });

/** A machine of the view: its row as the coordinator keeps it, its slots, limits, and the pace of its account of each runner it holds (Claude's by default). */
const machine = (name, { slots = 4, m = {}, limits = null, pace = { kind: 'free' }, paces = { claude: pace }, row = {} } = {}) => ({
  row: { name, lastSyncAt: NOW - 5_000, metrics: metrics(m), away: null, drained: null, measured: MEASURED, ...row },
  slots, limits, paces,
});
const AGENTS = {
  careful: { name: 'careful', runner: 'claude', model: 'opus', effort: 'high', argv: ['claude', '-p', '{text}'] },
  quick: { name: 'quick', runner: 'codex', model: 'gpt-5-codex', effort: 'low', argv: ['codex', 'exec', '{text}'] },
  codegen: { name: 'codegen', runner: 'script', model: null, effort: null, argv: ['npm', 'run', 'db:generate'] },
};
const run = (task, folders = [], agent = null) => ({ spec: { ...ORDERS.run[0], id: `atlas/billing/${task}/a1`, task, branch: `run/billing/${task}/a1`, folders, ...(agent && { agent: AGENTS[agent] }) }, folders });
const live = (id, on, startedAt, state = 'running', agent = null) => ({
  id, item: id.replace(/\/a\d+$/, ''), n: 1, kind: 'work', machine: on, branch: null, from: 'c'.repeat(40), orderedAt: startedAt,
  life: state === 'running' ? { state, startedAt, head: null } : { state }, ...(agent && { spec: { ...ORDERS.run[0], id, agent: AGENTS[agent] } }),
});
const view = (more) => ({ now: NOW, startedAt: NOW - 3_600_000, coordinator: 'alpha', machines: [], live: [], runs: [], ...more });
const starts = (decisions) => decisions.filter((d) => d.kind === 'start').map((d) => [d.spec.task, d.machine]);
const stops = (decisions) => decisions.filter((d) => d.kind === 'stop').map((d) => [d.attempt, d.why]);

test('headroom is the smallest of free slots, load room and memory room, in attempts', () => {
  assert.equal(room({}), 4, 'slots bind');
  assert.equal(room({ running: 3 }), 1);
  assert.equal(room({ metrics: metrics({ cores: 4, load: 2.5 }) }), 1, 'load: (4 x 1.5 - 2.5) / 1.8');
  assert.equal(room({ metrics: metrics({ ram: 64, free: 8.5 }) }), 2, 'memory: (8.5 GB - 6.4 GB floor) / 1 GB');
  assert.equal(room({ limits: { load: 28, freeMemory: null }, metrics: metrics({ load: 25 }) }), 1, 'a load limit of fleet.yaml replaces the default');
  assert.equal(room({ limits: { load: null, freeMemory: 58 * GB }, metrics: metrics({ free: 60 }) }), 2, 'so does a memory floor');
  assert.equal(room({ measured: { loadPerAttempt: 10, memoryPerAttempt: GB } }), 4, 'measured cost: (48 - 2) / 10');
});

test('a saturated machine, or one that cannot be told, has no headroom', () => {
  assert.equal(room({ metrics: metrics({ cores: 4, load: 7 }) }), 0, 'above its maximum load');
  assert.equal(room({ metrics: metrics({ free: 6 }) }), 0, 'below its memory floor');
  assert.equal(room({ metrics: metrics({ pressure: 'critical' }) }), 0);
  assert.equal(room({ metrics: metrics({ disk: 0.04 }) }), 0);
  assert.equal(room({ metrics: null }), 0);
  for (const [key, value] of [['drained', true], ['away', true], ['reachable', false], ['slots', 0]]) assert.equal(room({ [key]: value }), 0, key);
});

test('the account pace halves the slots from 80 percent and gives none from 90 or at a limit', () => {
  assert.equal(room({ pace: { kind: 'half', percent: 85, window: 'week' } }), 2);
  assert.equal(room({ pace: { kind: 'half', percent: 85, window: 'week' }, running: 2 }), 0);
  assert.equal(room({ pace: { kind: 'none', percent: 91, window: 'week', resetAt: null } }), 0);
  assert.equal(room({ pace: { kind: 'paused', resetAt: null } }), 0);
  assert.equal(room({ pace: { kind: 'unread' } }), 4, 'unread: pacing waits for a limit message');
});

test('the roomiest machine takes the run: 6 free slots at load 10 of 28 before 2 free at load 3 of 3', () => {
  const a = machine('aaa', { slots: 6, limits: { load: 28, freeMemory: null }, m: { cores: 28, load: 10 } });
  const b = machine('bbb', { slots: 2, limits: { load: 3, freeMemory: null }, m: { cores: 4, load: 3 } });
  assert.deepEqual(starts(place(view({ machines: [b, a], runs: [run('1.1')] }))), [['1.1', 'aaa']]);
});

test('a saturated machine gets no new run, even when it is the only one', () => {
  const full = machine('alpha', { m: { cores: 4, load: 7 } });
  const low = machine('beta', { m: { free: 5 } });
  assert.deepEqual(place(view({ machines: [full, low], runs: [run('1.1')] })), []);
});

test('runs go in queue order, to the most room each time; ties to the coordinator, then by name', () => {
  const decisions = place(view({ machines: [machine('beta', { slots: 2 }), machine('alpha', { slots: 2 }), machine('gamma', { slots: 1 })], runs: ['1.1', '1.2', '1.3', '1.4', '1.5', '1.6'].map((t) => run(t)) }));
  assert.deepEqual(starts(decisions), [['1.1', 'alpha'], ['1.2', 'beta'], ['1.3', 'alpha'], ['1.4', 'beta'], ['1.5', 'gamma']]);
});

test('two runs whose folders overlap never start in the same tick', () => {
  const overlap = (a, b) => a.find((x) => b.some((y) => x === y || x.startsWith(`${y}/`) || y.startsWith(`${x}/`))) ?? null;
  const machines = [machine('alpha', { slots: 4 })];
  const runs = [run('1.1', ['packages/db']), run('1.2', ['packages/db/migrations']), run('1.3', ['apps/web']), run('1.4', [])];
  assert.deepEqual(starts(place(view({ machines, runs }), { overlap })), [['1.1', 'alpha'], ['1.3', 'alpha'], ['1.4', 'alpha']]);
});

// The page reads placement's headroom only once the integrator lets src/core import
// src/work/core and serves it to the page (docs/work-build/b.md). Until then the page keeps its
// own share of room, and the last input below, a small idle machine beside a big loaded one,
// is where the two disagree.
test('the page and the coordinator pick the same machine on the same input', () => {
  const inputs = [
    [{ cores: 12, load: 9, ram: 32, free: 7 }, { cores: 16, load: 4, ram: 64, free: 41 }],
    [{ cores: 8, load: 0 }, { cores: 32, load: 0 }],
    [{ cores: 8, load: 0.5, ram: 16, free: 12, disk: 0.06 }, { cores: 8, load: 4, ram: 16, free: 8 }],
    [{ cores: 64, load: 60 }, { cores: 4, load: 0 }],
    [{ cores: 4, load: 1, ram: 8, free: 2 }, { cores: 4, load: 1, ram: 8, free: 6 }],
    [{ cores: 4, load: 0 }, { cores: 32, load: 20 }],
  ];
  for (const [one, two] of inputs) {
    const names = ['m-one', 'm-two'];
    const page = nextMachine([one, two].map((m, i) => ({ name: names[i], reachable: true, metrics: metrics(m) }))).name;
    const machines = [one, two].map((m, i) => machine(names[i], { slots: 256, m }));
    const [[, coordinator]] = starts(place(view({ coordinator: 'nobody', machines, runs: [run('1.1')] })));
    assert.equal(page, coordinator, JSON.stringify([one, two]));
  }
});

test('a lease runs from the last sync, or from the coordinator start when that is later', () => {
  const attempt = live('atlas/billing/2.2/a1', 'beta', 1);
  assert.deepEqual(leaseOf({ name: 'beta', lastSyncAt: NOW - 10 }, attempt, NOW - 100), { attempt: attempt.id, machine: 'beta', renewedAt: NOW - 10, expiresAt: NOW - 10 + LEASE_MS });
  assert.equal(leaseOf({ name: 'beta', lastSyncAt: NOW - 1_000_000 }, attempt, NOW - 100).renewedAt, NOW - 100);
  assert.equal(leaseOf({ name: 'beta', lastSyncAt: null }, attempt, NOW - 100).renewedAt, NOW - 100);
});

test('a machine silent 3 minutes loses its attempts, and their items go to another machine', () => {
  const silent = machine('beta', { row: { lastSyncAt: NOW - LEASE_MS - 1 } });
  const lost = live('atlas/billing/1.1/a1', 'beta', NOW - 600_000);
  const again = { ...run('1.1'), spec: { ...run('1.1').spec, id: 'atlas/billing/1.1/a2', branch: 'run/billing/1.1/a2' } };
  const decisions = place(view({ machines: [silent, machine('gamma')], live: [lost], runs: [again] }));
  assert.deepEqual(stops(decisions), [['atlas/billing/1.1/a1', 'lost']]);
  assert.deepEqual(starts(decisions), [['1.1', 'gamma']]);
  const justInTime = machine('beta', { row: { lastSyncAt: NOW - LEASE_MS } });
  assert.deepEqual(place(view({ machines: [justInTime], live: [lost] })), [], 'at exactly 3 minutes it still holds');
  const restarted = place(view({ startedAt: NOW - 60_000, machines: [silent], live: [lost] }));
  assert.deepEqual(stops(restarted), [], 'a coordinator that just started loses no machine for its own absence');
});

test('below its memory floor a machine stops its youngest attempt, once per sync', () => {
  const low = machine('beta', { m: { free: 5 }, row: { running: 3 } });
  const three = [live('atlas/billing/1.1/a1', 'beta', NOW - 300), live('atlas/billing/1.2/a1', 'beta', NOW - 100), live('atlas/billing/1.3/a1', 'beta', NOW - 200)];
  const decisions = place(view({ machines: [low], live: three, runs: [run('1.4')] }));
  assert.deepEqual(stops(decisions), [['atlas/billing/1.2/a1', 'drain']]);
  assert.deepEqual(starts(decisions), []);
  const after = place(view({ machines: [low], live: three.filter((a) => a.id !== 'atlas/billing/1.2/a1') }));
  assert.deepEqual(stops(after), [], 'the next stop waits for a reading taken after this one');
});

test('a machine drained by a person finishes its attempts and takes nothing new', () => {
  const drained = machine('beta', { row: { drained: { by: 'maya', why: 'maintenance', at: NOW - 10 } } });
  const running = [live('atlas/billing/1.1/a1', 'beta', NOW - 300)];
  assert.deepEqual(place(view({ machines: [drained], live: running, runs: [run('1.2')] })), []);
});

test('a paused account requeues the attempts of its machines; a machine away takes nothing', () => {
  const paused = machine('beta', { pace: { kind: 'paused', resetAt: NOW + 60_000 } });
  const decisions = place(view({ machines: [paused], live: [live('atlas/billing/1.1/a1', 'beta', NOW - 300)], runs: [run('1.2')] }));
  assert.deepEqual(stops(decisions), [['atlas/billing/1.1/a1', 'usage']]);
  assert.deepEqual(starts(decisions), []);
  const away = machine('beta', { row: { away: 'on battery' } });
  assert.deepEqual(place(view({ machines: [away], runs: [run('1.2')] })), []);
});

test('an ordered attempt counts against the slots, and an item with a live attempt is not started twice', () => {
  const one = machine('alpha', { slots: 1 });
  assert.deepEqual(place(view({ machines: [one], live: [live('atlas/billing/1.1/a1', 'alpha', NOW, 'ordered')], runs: [run('1.2')] })), []);
  const two = machine('alpha', { slots: 2 });
  assert.deepEqual(place(view({ machines: [two], live: [live('atlas/billing/1.1/a1', 'alpha', NOW, 'ordered')], runs: [run('1.1')] })), []);
});

// ---------------------------------------------------------------- why a ready run was not started (6b.2)

const notStarted = (v, parts) => Object.fromEntries(whyNotStarted(v, place(v, parts), parts));

test('a ready run not started is said to wait for a slot when every slot is taken', () => {
  const v = view({ machines: [machine('alpha', { slots: 1 })], runs: [run('1.1'), run('1.2')] });
  assert.deepEqual(notStarted(v), { 'atlas/billing/1.2': 'slots' });
  const full = view({ machines: [machine('alpha', { slots: 1 })], live: [live('atlas/search/1.1/a1', 'alpha', NOW - 60_000)], runs: [run('1.1')] });
  assert.deepEqual(notStarted(full), { 'atlas/billing/1.1': 'slots' });
});

test('it waits for the usage of its account when the pace took the slots that were free', () => {
  const half = { kind: 'half', percent: 85, window: 'week' };
  const v = view({ machines: [machine('alpha', { slots: 2, pace: half })], live: [live('atlas/search/1.1/a1', 'alpha', NOW - 60_000)], runs: [run('1.1')] });
  assert.deepEqual(notStarted(v), { 'atlas/billing/1.1': 'usage' });
  assert.deepEqual(notStarted(view({ machines: [machine('alpha', { pace: { kind: 'paused', resetAt: null } })], runs: [run('1.1')] })), { 'atlas/billing/1.1': 'usage' });
});

test('it waits for a machine when slots are free but no machine can take work: lost, drained, away or saturated', () => {
  for (const one of [
    machine('alpha', { row: { lastSyncAt: NOW - LEASE_MS - 1 } }),
    machine('alpha', { row: { drained: { by: 'maya', why: 'disk', at: NOW } } }),
    machine('alpha', { row: { away: 'on battery' } }),
    machine('alpha', { m: { cores: 4, load: 7 } }),
  ]) assert.deepEqual(notStarted(view({ machines: [one], runs: [run('1.1')] })), { 'atlas/billing/1.1': 'machine' });
});

test('it waits for a folder when a run started in the same tick owns one of its folders', () => {
  const overlap = (a, b) => a.find((x) => b.includes(x)) ?? null;
  const v = view({ machines: [machine('alpha', { slots: 4 })], runs: [run('1.1', ['db']), run('1.2', ['db']), run('1.3', ['web'])] });
  assert.deepEqual(notStarted(v, { overlap }), { 'atlas/billing/1.2': 'owner' });
});

test('a run that started is not named, and a tick with no run names nothing', () => {
  assert.deepEqual(notStarted(view({ machines: [machine('alpha')], runs: [run('1.1')] })), {});
  assert.deepEqual(notStarted(view({ machines: [machine('alpha')] })), {});
});

test('with limits as fleet.yaml writes them, the cause of each run not started agrees with what place started', () => {
  const written = fleetLimits({ load: 64, freeMemory: { megabytes: 512 }, freeDisk: null });
  const v = view({ machines: [machine('alpha', { slots: 2, limits: written }), machine('beta', { slots: 1, limits: written })], runs: ['1.1', '1.2', '1.3', '1.4'].map((task) => run(task)) });
  const started = starts(place(v));
  assert.equal(started.length, 3, 'every slot is filled: the limits are in the units headroom reads');
  const waiting = notStarted(v);
  assert.deepEqual(waiting, { 'atlas/billing/1.4': 'slots' });
  for (const [task] of started) assert.equal(waiting[`atlas/billing/${task}`], undefined);
});

// ---------------------------------------------------------------- the critical chain first

const behindRun = (task, folders, behind) => ({ ...run(task, folders), behind });

test('the run with the longest chain behind it starts first, whatever the order it is given in; a tie keeps that order', () => {
  const one = view({ machines: [machine('alpha', { slots: 1 })], runs: [behindRun('1.1', [], 0), behindRun('1.2', [], 2), behindRun('1.3', [], 2)] });
  assert.deepEqual(starts(place(one)), [['1.2', 'alpha']]);
  assert.deepEqual(notStarted(one), { 'atlas/billing/1.1': 'slots', 'atlas/billing/1.3': 'slots' });
  const two = view({ machines: [machine('alpha', { slots: 2 })], runs: [behindRun('1.1', [], 0), behindRun('1.3', [], 2), behindRun('1.2', [], 2)] });
  assert.deepEqual(starts(place(two)), [['1.3', 'alpha'], ['1.2', 'alpha']]);
});

test('two runs that want one folder: the one with more behind it takes it, and whyNotStarted names the folder for the other', () => {
  for (const runs of [
    [behindRun('3.2', ['packages/api/src/routes/meta'], 0), behindRun('1.2', ['packages/api'], 2)],
    [behindRun('1.2', ['packages/api'], 2), behindRun('3.2', ['packages/api/src/routes/meta'], 0)],
  ]) {
    const v = view({ machines: [machine('alpha', { slots: 4 })], runs });
    assert.deepEqual(starts(place(v)), [['1.2', 'alpha']]);
    assert.deepEqual(notStarted(v), { 'atlas/billing/3.2': 'owner' });
  }
});

test('on a snapshot of a plan, the queue and placement agree: the chain takes the shared folder, and the cause of the other is the folder', () => {
  const tasksMd = (groups) => groups.map(([heading, ...lines]) => `## ${heading}\n\n${lines.map(([t, done]) => `- [${done ? 'x' : ' '}] ${t}`).join('\n')}\n`).join('\n');
  const work = {
    version: 1, project: 'atlas', integration: 'integ/main', people: [], numbered: {}, tests: { full: 'npm test', folders: {} },
    run: [{ change: 'billing', waits: [] }], owners: { billing: { 1: ['packages/api'], 3: ['packages/api/src/routes/meta'] } },
    agents: { rules: null, timeLimit: { ms: 7_200_000, written: '2h' }, attempts: 3, command: null },
  };
  const queue = buildQueue({ work, tasks: { billing: tasksMd([['1. Api', ['1.1 Done', true], ['1.2 Quotes', false], ['1.3 Bookings', false]], ['3. Meta', ['3.1 Version', true], ['3.2 Stats', false]]]) }, active: [] });
  const runs = queue.items.filter((i) => !i.wait).map((i) => behindRun(i.task, i.folders, i.behind));
  assert.deepEqual(runs.map((r) => [r.spec.task, r.behind]), [['1.2', 1], ['3.2', 0]]);
  for (const given of [runs, runs.toReversed()]) {
    const v = view({ machines: [machine('alpha', { slots: 2 }), machine('beta', { slots: 2 })], runs: given });
    assert.deepEqual(starts(place(v)).map(([task]) => task), ['1.2']);
    assert.deepEqual(notStarted(v), { 'atlas/billing/3.2': 'owner' });
  }
});

// ---------------------------------------------------------------- accounts per runner (2.4, work-agents "Accounts per runner")

const FREE = { kind: 'free' };
/** alpha holds main (claude) and team (codex); beta holds main only. */
const twoRunners = (alpha = {}, beta = {}) => [machine('alpha', { paces: { claude: FREE, codex: FREE, ...alpha } }), machine('beta', { paces: { claude: FREE, ...beta } })];
const by = (decisions) => Object.fromEntries(decisions.filter((d) => d.kind === 'start').map((d) => [d.spec.task, d.machine]));

test('2.4: items on quick (codex) go to alpha only; careful and codegen (script) to either', () => {
  const runs = [run('1.1', [], 'quick'), run('1.2', [], 'careful'), run('1.3', [], 'quick'), run('1.4', [], 'codegen'), run('1.5', [], 'quick'), run('1.6', [], 'careful')];
  const placed = by(place(view({ machines: twoRunners(), runs })));
  assert.deepEqual(placed, { 1.1: 'alpha', 1.2: 'beta', 1.3: 'alpha', 1.4: 'beta', 1.5: 'alpha', 1.6: 'beta' });
  const full = by(place(view({ machines: twoRunners(), live: ['2.1', '2.2', '2.3', '2.4'].map((t) => live(`atlas/search/${t}/a1`, 'alpha', NOW - 60_000, 'running', 'careful')), runs })));
  assert.deepEqual(full, { 1.2: 'beta', 1.4: 'beta', 1.6: 'beta' }, 'alpha full: the codex items wait, the others take beta');
  assert.deepEqual(notStarted(view({ machines: twoRunners(), live: ['2.1', '2.2', '2.3', '2.4'].map((t) => live(`atlas/search/${t}/a1`, 'alpha', NOW - 60_000, 'running', 'careful')), runs })),
    { 'atlas/billing/1.1': 'slots', 'atlas/billing/1.3': 'slots', 'atlas/billing/1.5': 'slots' });
});

test('2.4: with no machine holding an account of codex, a ready item on quick is not started, its cause runner', () => {
  const v = view({ machines: [machine('alpha'), machine('beta')], runs: [run('1.1', [], 'quick'), run('1.2', [], 'careful'), run('1.3', [], 'codegen')] });
  assert.deepEqual(by(place(v)), { 1.2: 'alpha', 1.3: 'beta' });
  assert.deepEqual(notStarted(v), { 'atlas/billing/1.1': 'runner' });
});

test('2.4: a script needs no account: it runs on a machine that holds only another runner\'s', () => {
  const codexOnly = machine('gamma', { paces: { codex: FREE } });
  assert.deepEqual(by(place(view({ machines: [codexOnly], runs: [run('1.1', [], 'codegen'), run('1.2', [], 'careful')] }))), { 1.1: 'gamma' });
  assert.deepEqual(notStarted(view({ machines: [codexOnly], runs: [run('1.2', [], 'careful')] })), { 'atlas/billing/1.2': 'runner' });
});

test('2.4: the codex account of alpha at its limit: alpha starts no codex item until the reset, still claude and script items, and stops only its codex attempts', () => {
  const paused = { kind: 'paused', resetAt: NOW + 3_600_000 };
  const lives = [live('atlas/search/2.1/a1', 'alpha', NOW - 60_000, 'running', 'quick'), live('atlas/search/2.2/a1', 'alpha', NOW - 60_000, 'running', 'careful'), live('atlas/search/2.3/a1', 'alpha', NOW - 60_000, 'running', 'codegen')];
  const v = view({ machines: [machine('alpha', { paces: { claude: FREE, codex: paused } })], live: lives, runs: [run('1.1', [], 'quick'), run('1.2', [], 'careful'), run('1.3', [], 'codegen')] });
  const decisions = place(v);
  assert.deepEqual(stops(decisions), [['atlas/search/2.1/a1', 'usage']]);
  assert.deepEqual(by(decisions), { 1.2: 'alpha', 1.3: 'alpha' });
  assert.deepEqual(notStarted(v), { 'atlas/billing/1.1': 'usage' });
  const after = view({ ...v, machines: [machine('alpha', { paces: { claude: FREE, codex: FREE } })], live: [] });
  assert.deepEqual(by(place(after)), { 1.1: 'alpha', 1.2: 'alpha', 1.3: 'alpha' }, 'its pace free again after the reset');
});

test('2.4: each account paces its own runner: claude at half pace halves the claude items only', () => {
  const half = { kind: 'half', percent: 85, window: 'week' };
  const v = view({ machines: [machine('alpha', { slots: 4, paces: { claude: half, codex: FREE } })], runs: [run('1.1', [], 'careful'), run('1.2', [], 'careful'), run('1.3', [], 'careful'), run('1.4', [], 'quick'), run('1.5', [], 'quick')] });
  assert.deepEqual(by(place(v)), { 1.1: 'alpha', 1.2: 'alpha', 1.4: 'alpha', 1.5: 'alpha' });
  assert.deepEqual(notStarted(v), { 'atlas/billing/1.3': 'usage' });
});
