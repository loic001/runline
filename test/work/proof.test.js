// `runline work report` (task 6b.2): what a run did and what held it back. The pure part
// (core/proof.js) on a small record whose every number is worked out by hand below, then on a
// run recorded from the end-to-end world (test/fixtures/work-run/record.js), then the command.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compareOf, compareLines, reportLines, reportOf } from '../../src/work/core/proof.js';
import { openState, STATE_FILE } from '../../src/work/state.js';
import { workMain } from '../../src/work/cli.js';

const T0 = Date.UTC(2026, 0, 5, 9);
const S = 1_000;
const sha = (c) => c.repeat(40);
const ev = (s, item, state, cause = null, attempt = null) => ({ at: T0 + s * S, item, state, cause, machine: attempt ? 'alpha' : null, attempt, stage: null });
const stageEv = (s, stage, commit, state) => ({ at: T0 + s * S, item: null, project: 'atlas', stage, commit, state, cause: null });
const att = (id, kind, ordered, ended, life = 'done') => ({ id, item: id.replace(/\/a\d+$/, ''), n: Number(id.split('/a').at(-1)), kind, machine: 'alpha', orderedAt: T0 + ordered * S, life: { state: life, endedAt: T0 + ended * S } });
const merged = (item, started, at, commit) => ({ project: 'atlas', item, attempt: `${item}/a9`, life: { state: 'merged', startedAt: T0 + started * S, at: T0 + at * S, commit } });

const [A11, A12, B11] = ['atlas/alpha/1.1', 'atlas/alpha/1.2', 'atlas/beta/1.1'];
/**
 * One slot on alpha. A11 works 50 s, its result is seen 10 s later, its review takes 20 s and is
 * seen 10 s later, it waits 10 s for the merger, which takes 30 s. A12 waits for A11 (order),
 * works 15 s, is seen 5 s later, merges in 10 s. B11 waits for the slot 170 s, works 30 s, is seen
 * 5 s later, is held by maya 20 s, merges in 15 s. Development deploys A11's merge in 20 s, fails
 * on A12's and goes back, and takes B11's 60 s after the way back.
 */
export const HAND = {
  fleet: { name: 'fleet', history: [{ at: T0, machines: { alpha: { slots: 1, account: 'main' } } }] },
  events: [
    ev(0, A11, 'running', 'work', `${A11}/a1`), ev(0, A12, 'waiting', 'order'), ev(0, B11, 'ready', 'slots'),
    ev(60, A11, 'running', 'review', `${A11}/a2`),
    ev(90, A11, 'merge-queued'),
    ev(130, A11, 'gone'),
    stageEv(130, 'development', sha('1'), 'deploying'), stageEv(140, 'development', sha('1'), 'checking'), stageEv(150, 'development', sha('1'), 'passed'),
    ev(135, A12, 'running', 'work', `${A12}/a1`),
    ev(155, A12, 'merge-queued'),
    stageEv(165, 'development', sha('2'), 'deploying'), stageEv(170, 'development', sha('2'), 'checking'),
    ev(170, B11, 'running', 'work', `${B11}/a1`), ev(170, A12, 'gone'),
    stageEv(175, 'development', sha('2'), 'failed'), stageEv(175, 'development', sha('2'), 'rolling-back'), stageEv(180, 'development', sha('2'), 'rolled-back'),
    ev(205, B11, 'held', 'maya'),
    ev(225, B11, 'merge-queued'),
    stageEv(240, 'development', sha('3'), 'deploying'), stageEv(250, 'development', sha('3'), 'checking'), stageEv(260, 'development', sha('3'), 'passed'),
    ev(245, B11, 'gone'),
  ].sort((a, b) => a.at - b.at).map((e, i) => ({ ...e, seq: i + 1 })),
  attempts: [att(`${A11}/a1`, 'work', 0, 50), att(`${A11}/a2`, 'review', 60, 80, 'reviewed'), att(`${A12}/a1`, 'work', 135, 150), att(`${B11}/a1`, 'work', 170, 200),
    att(`${B11}/a0`, 'work', 300, 300, 'failed')].map((a) => (a.life.state === 'failed' ? { ...a, orderedAt: T0, life: { ...a.life, endedAt: T0, reason: { kind: 'not-ticked' } } } : a)),
  merges: [merged(A11, 100, 130, sha('1')), merged(A12, 155, 165, sha('2')), merged(B11, 225, 240, sha('3'))],
  stageRuns: [],
  usage: [
    { attempt: `${A11}/a1`, account: null, machine: 'alpha', at: T0 + 10 * S, tokens: null, costUsd: 2, window: null, limit: null },
    { attempt: `${B11}/a1`, account: 'main', machine: 'alpha', at: T0 + 180 * S, tokens: null, costUsd: 1, window: null, limit: null },
  ],
};

const near = (a, b) => Math.abs(a - b) < 1e-9;

test('each item\'s waits and work add up to its time from ready to merged, cause by cause as worked out by hand', () => {
  const r = reportOf(HAND);
  const by = Object.fromEntries(r.items.map((i) => [i.item, i]));
  assert.deepEqual(by[A11].causes, { work: 50 * S, tick: 20 * S, review: 20 * S, 'merge-queue': 10 * S, merge: 30 * S });
  assert.deepEqual(by[A12].causes, { order: 135 * S, work: 15 * S, tick: 5 * S, merge: 10 * S });
  assert.deepEqual(by[B11].causes, { slots: 170 * S, work: 30 * S, tick: 5 * S, person: 20 * S, merge: 15 * S });
  for (const item of r.items) {
    assert.equal(Object.values(item.causes).reduce((a, b) => a + b, 0), item.mergedAt - item.readyAt, `${item.item} adds up`);
  }
  assert.deepEqual(r.items.map((i) => i.mergedAt - i.readyAt), [130 * S, 165 * S, 240 * S]);
  assert.deepEqual(r.unbalanced, []);
});

test('the report gives tasks per hour, ready to merged, merged to each stage, idle slot time, failures, usage, and the largest limiter', () => {
  const r = reportOf(HAND);
  assert.deepEqual([r.window.from, r.window.to, r.merged], [T0, T0 + 240 * S, 3]);
  assert.ok(near(r.perHour, 45), '3 tasks in 4 minutes');
  assert.deepEqual(r.readyToMerged, { count: 3, median: 165 * S, p90: 240 * S });
  assert.deepEqual(r.toStage, [{ stage: 'development', count: 3, median: 20 * S, p90: 95 * S }]);
  const a12 = r.items.find((i) => i.item === A12);
  assert.deepEqual(a12.stages, { development: { at: T0 + 260 * S, causes: { 'stage-work': 30 * S, 'stopped-stage': 65 * S } } }, 'its deploy failed, the stage stopped until the next commit passed');
  assert.deepEqual(r.idle, [{ machine: 'alpha', slots: 1, slotMs: 240 * S, busyMs: 115 * S, idleShare: 125 / 240, lostMs: 0 }]);
  assert.deepEqual(r.failed, [{ cause: 'not-ticked', count: 1 }]);
  assert.deepEqual(r.usage, [{ account: 'main', costUsd: 3, tokens: 0, samples: 2 }]);
  assert.deepEqual(r.waits.slice(0, 3).map((w) => [w.cause, w.ms]), [['slots', 170 * S], ['order', 135 * S], ['work', 95 * S]]);
  assert.deepEqual([r.limiter.cause, r.limiter.ms], ['slots', 170 * S], 'agent work is not a limiter: the largest wait is');
  const text = reportLines(r).join('\n');
  assert.match(text, /3 tasks merged in 4\.0 min: 45\.0 an hour/);
  assert.match(text, /largest limiter: no free slot, 170 s, 32% of the time from ready to merged/);
  assert.match(text, /alpha +1 slot +52% idle/);
});

test('a window keeps the items merged inside it', () => {
  const r = reportOf(HAND, { from: T0 + 150 * S, to: T0 + 300 * S });
  assert.deepEqual(r.items.map((i) => i.item), [A12, B11]);
  assert.ok(near(r.perHour, 2 / (150 / 3600)));
});

/** The same record with every time from T0 stretched by `factor`, and `slots` on alpha. */
function stretched(record, factor, slots = 1) {
  const t = (at) => T0 + Math.round((at - T0) * factor);
  return {
    ...record,
    fleet: { name: 'fleet', history: [{ at: T0, machines: { alpha: { slots, account: 'main' } } }] },
    events: record.events.map((e) => ({ ...e, at: t(e.at) })),
    attempts: record.attempts.map((a) => ({ ...a, orderedAt: t(a.orderedAt), life: { ...a.life, endedAt: t(a.life.endedAt) } })),
    merges: record.merges.map((m) => ({ ...m, life: { ...m.life, startedAt: t(m.life.startedAt), at: t(m.life.at) } })),
    usage: record.usage.map((u) => ({ ...u, at: t(u.at) })),
  };
}

test('two runs of one setting that differ by more than a tenth are said not repeatable, with both numbers', () => {
  const close = compareOf(reportOf(HAND), reportOf(stretched(HAND, 1.05)));
  assert.equal(close.sameSetting, true);
  assert.deepEqual(close.apart, []);
  const far = compareOf(reportOf(HAND), reportOf(stretched(HAND, 1.25)));
  assert.deepEqual(far.apart.map((a) => a.what), ['tasks per hour', 'ready to merged, median']);
  const text = compareLines(far).join('\n');
  assert.match(text, /not repeatable: these two runs of one setting differ by more than a tenth/);
  assert.match(text, /tasks per hour +45\.0 +36\.0/);
});

test('two settings side by side: the speed-up and the waits that changed it', () => {
  const faster = stretched(HAND, 0.5, 2);
  const c = compareOf(reportOf(HAND), reportOf(faster));
  assert.equal(c.sameSetting, false);
  const text = compareLines(c).join('\n');
  assert.match(text, /B merges 2\.00 times as many tasks an hour as A/);
  assert.match(text, /slots +alpha 1 +alpha 2/);
  assert.match(text, /no free slot +170 s +85 s/);
});

// ---------------------------------------------------------------- on a recorded run of the real parts

const RUN = JSON.parse(readFileSync(join(import.meta.dirname, '../fixtures/work-run/run.json'), 'utf8'));

test('on a recorded run of the real coordinator, every item merged adds up, and the record explains its own speed', () => {
  const r = reportOf(RUN);
  assert.equal(r.merged, 8);
  assert.deepEqual(r.unbalanced, [], 'no item whose waits do not add up');
  for (const item of r.items) assert.equal(Object.values(item.causes).reduce((a, b) => a + b, 0), item.mergedAt - item.readyAt, item.item);
  const total = r.items.reduce((sum, i) => sum + i.mergedAt - i.readyAt, 0);
  assert.equal(r.waits.reduce((sum, w) => sum + w.ms, 0), total, 'the causes add up to the run');
  assert.deepEqual(r.failed, [{ cause: 'red-merge', count: 1 }], 'the poisoned merge');
  assert.deepEqual(r.toStage.map((s) => s.stage), ['development', 'staging', 'production']);
  assert.ok(r.items.every((i) => i.stages.production), 'every item reached production');
  // the scripted agent takes no time on the test clock: what holds the run is the tick and the order between tasks
  assert.ok(['order', 'tick'].includes(r.limiter.cause), r.limiter.cause);
  assert.ok(r.notes.some((n) => /agents took/.test(n)), 'the report says the agents took almost no time, so the number measures the loop');
});

test('a refused merge and a wrong end are counted among the causes of failed attempts', () => {
  const end = RUN.attempts.find((a) => a.life.state === 'reviewed');
  const failedAs = (n, reason) => ({ ...end, id: end.id.replace(/a\d+$/, `a9${n}`), kind: 'work', life: { state: 'failed', endedAt: end.life.endedAt, reason } });
  const r = reportOf({ ...RUN, attempts: [...RUN.attempts, failedAs(1, { kind: 'refused-merge', output: 'not-ticked' }), failedAs(2, { kind: 'wrong-end', of: 'work' })] });
  assert.deepEqual(r.failed.map((f) => f.cause).sort(), ['red-merge', 'refused-merge', 'wrong-end']);
});

// ---------------------------------------------------------------- the command

function stateFrom(record) {
  const root = mkdtempSync(join(tmpdir(), 'runline-report-'));
  mkdirSync(join(root, '.runline'));
  const state = openState(join(root, STATE_FILE));
  state.transaction(() => {
    for (const table of ['events', 'usage']) for (const { seq: _, ...row } of record[table]) state.append(table, row);
    for (const table of ['attempts', 'merges', 'stageRuns']) for (const row of record[table]) state.put(table, row);
    state.put('meta', record.fleet);
  });
  state.close();
  return root;
}

const run = async (args) => {
  const out = [];
  const code = await workMain(['report', ...args], { print: (t) => out.push(t), complain: (t) => out.push(t), cwd: tmpdir(), hostname: 'alpha' });
  return { code, out: out.join('') };
};

test('runline work report reads a state and prints the report, or its JSON, or two side by side', async () => {
  const a = stateFrom(HAND);
  const b = stateFrom(stretched(HAND, 1.25));
  const text = await run(['--root', a]);
  assert.equal(text.code, 0, text.out);
  assert.match(text.out, /largest limiter: no free slot/);
  const json = await run(['--root', a, '--json']);
  assert.deepEqual(JSON.parse(json.out).readyToMerged, { count: 3, median: 165 * S, p90: 240 * S });
  const both = await run(['--compare', join(a, STATE_FILE), join(b, STATE_FILE)]);
  assert.equal(both.code, 0, both.out);
  assert.match(both.out, /not repeatable/);
  const none = await run(['--root', join(a, 'nowhere')]);
  assert.deepEqual([none.code, /no state/.test(none.out)], [1, true]);
});

test('a task seen ticked by a tick that began just before the push is the end of the merge, not a time with no cause', () => {
  // the tick that wrote `gone` took its time before it read the branch; the merge's push came between
  const record = {
    fleet: HAND.fleet,
    events: [ev(0, A11, 'running', 'work', `${A11}/a1`), ev(50, A11, 'merge-queued'), ev(60, A11, 'merging'), { ...ev(90, A11, 'gone'), at: T0 + 90 * S - 36 }].map((e, i) => ({ ...e, seq: i + 1 })),
    attempts: [att(`${A11}/a1`, 'work', 0, 50)],
    merges: [merged(A11, 60, 90, sha('1'))],
    stageRuns: [],
    usage: [],
  };
  const [item] = reportOf(record).items;
  assert.deepEqual(item.causes, { work: 50 * S, 'merge-queue': 10 * S, merge: 30 * S });
  assert.equal(reportOf(record).waits.some((w) => w.cause === 'other'), false);
});

test('when the order of the plan is the largest wait, the report also names the largest wait besides it', () => {
  // A12 waits 400 s for A11, which waited 300 s for the slot: order is the largest wait, the slot is behind it
  const record = {
    fleet: HAND.fleet,
    events: [ev(0, A11, 'ready', 'slots'), ev(0, A12, 'waiting', 'order'), ev(300, A11, 'running', 'work', `${A11}/a1`), ev(400, A11, 'gone'),
      ev(400, A12, 'running', 'work', `${A12}/a1`), ev(450, A12, 'gone')].map((e, i) => ({ ...e, seq: i + 1 })),
    attempts: [att(`${A11}/a1`, 'work', 300, 390), att(`${A12}/a1`, 'work', 400, 440)],
    merges: [merged(A11, 390, 400, sha('1')), merged(A12, 440, 450, sha('2'))],
    stageRuns: [],
    usage: [],
  };
  const r = reportOf(record);
  assert.deepEqual([r.limiter.cause, r.besideOrder.cause, r.besideOrder.ms], ['order', 'slots', 300 * S]);
  assert.match(reportLines(r).join('\n'), /largest limiter: order after another task, 6.7 min, 47% of the time from ready to merged; besides the order of the plan: no free slot, 5.0 min, 35%/);
  assert.equal(reportOf(HAND).besideOrder, null, 'said only when order is the largest');
});

test('agent time is read on one clock, the coordinator\'s: a machine whose clock is an hour behind changes nothing', () => {
  const behind = { ...HAND, attempts: HAND.attempts.map((a) => (a.id === `${A11}/a1` ? { ...a, life: { ...a.life, endedAt: a.life.endedAt - 3_600_000 }, endSeenAt: T0 + 60 * S } : a)) };
  const a11 = reportOf(behind).items.find((i) => i.item === A11);
  assert.equal(a11.causes.work, 60 * S, 'from its order to when the coordinator read its end');
  assert.equal(reportOf(behind).idle[0].busyMs, reportOf(HAND).idle[0].busyMs + 10 * S, 'the slot is busy until the coordinator read the end');
});

test('items that stopped or did not finish are shown beside the merged ones, with their time so far, and the report says they exist', () => {
  const C11 = 'atlas/gamma/1.1';
  const C12 = 'atlas/gamma/1.2';
  const more = { ...HAND, events: [...HAND.events, ev(10, C11, 'running', 'work', `${C11}/a1`), ev(100, C11, 'stopped', '3 failures'), ev(200, C12, 'ready', 'slots')].sort((a, b) => a.at - b.at).map((e, i) => ({ ...e, seq: i + 1 })) };
  const r = reportOf(more);
  assert.deepEqual(r.readyToMerged, { count: 3, median: 165 * S, p90: 240 * S }, 'merged items only, as before');
  assert.deepEqual(r.open, [{ item: C11, state: 'stopped', readyAt: T0 + 10 * S, soFar: 230 * S }, { item: C12, state: 'unfinished', readyAt: T0 + 200 * S, soFar: 40 * S }]);
  const lines = reportLines(r);
  assert.ok(lines.includes('not merged: 1 stopped and 1 unfinished item, left out of ready to merged; their time so far:'), lines.join('\n'));
  assert.ok(lines.includes(`  ${C11}  stopped  3.8 min`), lines.join('\n'));
  assert.ok(r.notes.some((n) => /^ready to merged counts merged items only: 2 items stopped or not finished/.test(n)), r.notes.join('\n'));
  assert.deepEqual(reportOf(HAND).open, []);
});

test('3.5: fix rounds are counted by cause, and the waits still add up to each item\'s time', () => {
  const fix = (id, ordered, ended, cause, life = 'done') => ({ ...att(id, 'fix', ordered, ended, life), spec: { found: cause === 'review' ? { cause, findings: ['x'] } : { cause, output: 'red' } } });
  const record = {
    ...HAND,
    attempts: [...HAND.attempts,
      fix(`${A12}/a3`, 151, 152, 'tests'), fix(`${A12}/a4`, 152, 153, 'tests', 'failed'), fix(`${B11}/a3`, 201, 202, 'review'), fix(`${B11}/a4`, 202, 203, 'conflict'),
      fix(`${B11}/a5`, 203, 204, 'tests', 'requeued')],
  };
  const r = reportOf(record);
  assert.deepEqual(r.fixes, [{ cause: 'tests', count: 2 }, { cause: 'conflict', count: 1 }, { cause: 'review', count: 1 }], 'a requeued fix is no round');
  assert.deepEqual(r.unbalanced, []);
  for (const item of r.items) assert.equal(Object.values(item.causes).reduce((a, b) => a + b, 0), item.mergedAt - item.readyAt, item.item);
  assert.match(reportLines(r).join('\n'), /\nfix rounds: tests 2, conflict 1, review 1\n/);
  assert.match(reportLines(reportOf(HAND)).join('\n'), /\nfix rounds: none\n/);
});

test('5.3: the report lists each merged task with the commands that proved it, their codes and times', () => {
  const rec = (command, code, ms) => ({ command, code, ms, head: sha('9'), tree: null, tail: 'never printed' });
  const withEvidence = {
    ...HAND,
    merges: HAND.merges.map((m) => (m.item === A11 ? { ...m, life: { ...m.life, evidence: [rec('npm test -w db', 0, 41 * S), rec('npm test', 0, 192 * S)] } } : m)),
    // a merge from before evidence: the attempt merged says what it ran
    attempts: HAND.attempts.map((a) => (a.id === `${B11}/a1` ? { ...a, life: { ...a.life, evidence: [rec('npm run e2e', 0, 9 * S)] } } : a)),
  };
  const r = reportOf({ ...withEvidence, merges: withEvidence.merges.map((m) => (m.item === B11 ? { ...m, attempt: `${B11}/a1` } : m)) });
  assert.deepEqual(r.tested, [
    { item: A11, commit: sha('1'), evidence: [{ command: 'npm test -w db', code: 0, ms: 41 * S }, { command: 'npm test', code: 0, ms: 192 * S }] },
    { item: A12, commit: sha('2'), evidence: [] },
    { item: B11, commit: sha('3'), evidence: [{ command: 'npm run e2e', code: 0, ms: 9 * S }] },
  ]);
  const lines = reportLines(r);
  const at = lines.indexOf('tested, per merged task:');
  assert.ok(at > 0, lines.join('\n'));
  assert.deepEqual(lines.slice(at + 1, at + 4), [
    `  ${A11}  npm test -w db: exit 0, 41 s; npm test: exit 0, 3.2 min`,
    `  ${A12}  nothing recorded`,
    `  ${B11.padEnd(A11.length)}  npm run e2e: exit 0, 9 s`,
  ]);
  assert.ok(!lines.join('\n').includes('never printed'), 'the lines of output are not in the report');
  assert.equal(reportOf(HAND).tested.every((t) => t.evidence.length === 0), true);
});
