import test from 'node:test';
import assert from 'node:assert/strict';
import { attemptState, agentState } from '../src/core/state.js';

const MIN = 60_000;
const NOW = 1_800_000_000_000;
const ago = (minutes) => NOW - minutes * MIN;
const result = (outcome, at, proof = 'result line of the journal') => ({ kind: 'result', outcome, at, proof, summary: null });
const stopped = (at, cause = null) => ({ kind: 'stopped', at, cause });

const cases = [
  // name, attempt fields, context, expected state, expected reason
  ['a sign one minute ago is running', { lastSignAt: ago(1) }, {}, 'running', 'recent-sign'],
  ['a start without any other sign yet is running', { startedAt: ago(1) }, {}, 'running', 'recent-sign'],
  ['exactly five minutes is still running', { lastSignAt: ago(5) }, {}, 'running', 'recent-sign'],
  ['six minutes without a sign is quiet', { lastSignAt: ago(6) }, {}, 'quiet', 'no-recent-sign'],
  ['an hour of silence is still quiet, never cut', { lastSignAt: ago(60) }, {}, 'quiet', 'no-recent-sign'],
  ['more than an hour of silence is unknown, never cut', { lastSignAt: ago(61) }, {}, 'unknown', 'long-silence'],
  ['days of silence are unknown, never cut or done', { lastSignAt: ago(9000) }, {}, 'unknown', 'long-silence'],
  ['no time at all is unknown', { startedAt: null, lastSignAt: null }, {}, 'unknown', 'no-sign'],
  ['a sign from the future is unknown', { lastSignAt: NOW + 2 * MIN }, {}, 'unknown', 'clock'],
  ['a small clock difference is accepted', { lastSignAt: NOW + 30_000 }, {}, 'running', 'recent-sign'],

  ['a proven done result is done', { lastSignAt: ago(9), evidence: [result('done', ago(9))] }, {}, 'done', 'result'],
  ['an untimed result counts', { lastSignAt: ago(9), evidence: [result('done', null)] }, {}, 'done', 'result'],
  ['done without proof is unknown', { lastSignAt: ago(9), evidence: [result('done', ago(9), null)] }, {}, 'unknown', 'no-proof'],
  ['done with a blank proof is unknown', { lastSignAt: ago(9), evidence: [result('done', ago(9), '  ')] }, {}, 'unknown', 'no-proof'],
  ['a result that says nothing is unknown', { lastSignAt: ago(1), evidence: [result(null, ago(1))] }, {}, 'unknown', 'no-outcome'],
  ['partial', { lastSignAt: ago(9), evidence: [result('partial', ago(9), null)] }, {}, 'partial', 'result'],
  ['blocked', { lastSignAt: ago(9), evidence: [result('blocked', ago(9), null)] }, {}, 'blocked', 'result'],
  ['lines written just after the result change nothing', { lastSignAt: ago(9) + 10_000, evidence: [result('done', ago(9))] }, {}, 'done', 'result'],
  ['work that goes on after the result is not done', { lastSignAt: ago(1), evidence: [result('done', ago(9))] }, {}, 'running', 'recent-sign'],
  ['of two results the later one counts', { lastSignAt: ago(1), evidence: [result('partial', ago(1)), result('done', ago(1) - 5000)] }, {}, 'partial', 'result'],
  ['two untimed results that differ: the less green', { lastSignAt: ago(9), evidence: [result('done', null), result('blocked', null)] }, {}, 'blocked', 'result'],
  ['an untimed done does not hide a timed partial', { lastSignAt: ago(9), evidence: [result('done', null), result('partial', ago(9))] }, {}, 'partial', 'result'],
  ['a silent untimed result does not hide partial', { lastSignAt: ago(9), evidence: [result(null, null), result('partial', null)] }, {}, 'partial', 'result'],
  ['a silent untimed result takes the green away', { lastSignAt: ago(9), evidence: [result('done', null), result(null, null)] }, {}, 'unknown', 'no-outcome'],

  ['a recorded stop is cut', { lastSignAt: ago(3), evidence: [stopped(ago(3))] }, {}, 'cut', 'stopped'],
  ['a recorded stop stays cut after days', { lastSignAt: ago(9000), evidence: [stopped(ago(9000))] }, {}, 'cut', 'stopped'],
  ['work that goes on after a stop is not cut', { lastSignAt: ago(1), evidence: [stopped(ago(30))] }, {}, 'running', 'recent-sign'],
  ['a stop after the result leaves the result', { lastSignAt: ago(3), evidence: [result('done', ago(3)), stopped(ago(3) + 2000)] }, {}, 'done', 'result'],
  ['resumed after its result, then stopped: cut', { lastSignAt: ago(3), evidence: [result('done', ago(40)), stopped(ago(3))] }, {}, 'cut', 'stopped'],
  ['resumed after a stop, with no sign since the stop is far: quiet', { lastSignAt: ago(20), evidence: [stopped(ago(40))] }, {}, 'quiet', 'no-recent-sign'],
  ['a stop long after the result never changes the result', { lastSignAt: ago(40), evidence: [result('partial', ago(40)), stopped(ago(3))] }, {}, 'partial', 'result'],

  ['a newer attempt after its last sign is cut', { lastSignAt: ago(3) }, { nextStartedAt: ago(2) }, 'cut', 'restarted'],
  ['a newer attempt after a long silence is cut', { lastSignAt: ago(900) }, { nextStartedAt: ago(2) }, 'cut', 'restarted'],
  ['a newer attempt while it still gives signs is not cut', { lastSignAt: ago(1) }, { nextStartedAt: ago(2) }, 'running', 'recent-sign'],
  ['a newer attempt does not change a result', { lastSignAt: ago(3), evidence: [result('done', ago(3))] }, { nextStartedAt: ago(2) }, 'done', 'result'],

  ['an unreadable source cannot show running', { lastSignAt: ago(1) }, { sourceOk: false }, 'unknown', 'source-error'],
  ['an unreadable source cannot show quiet', { lastSignAt: ago(9) }, { sourceOk: false }, 'unknown', 'source-error'],
  ['an unreadable source keeps a proven result', { lastSignAt: ago(9), evidence: [result('done', ago(9))] }, { sourceOk: false }, 'done', 'result'],
  ['unread evidence takes done away', { lastSignAt: ago(9), unread: 1, evidence: [result('done', ago(9))] }, {}, 'unknown', 'unread-evidence'],
  ['unread evidence takes running away', { lastSignAt: ago(1), unread: 1 }, {}, 'unknown', 'unread-evidence'],
  ['unread evidence keeps cut', { lastSignAt: ago(1), unread: 1, evidence: [stopped(ago(1))] }, {}, 'cut', 'stopped'],
];

for (const [name, fields, context, state, reason] of cases) {
  test(name, () => {
    const attempt = { startedAt: ago(10_000), lastSignAt: null, evidence: [], unread: 0, ...fields };
    const got = attemptState(attempt, { now: NOW, sourceOk: true, nextStartedAt: null, ...context });
    assert.deepEqual([got.state, got.reason], [state, reason]);
  });
}

test('a cut carries the cause and the time of the stop', () => {
  const got = attemptState({ startedAt: ago(9), lastSignAt: ago(3), unread: 0, evidence: [stopped(ago(2), 'stopped by a person')] }, { now: NOW, sourceOk: true });
  assert.deepEqual(got, { state: 'cut', reason: 'stopped', endedAt: ago(2), cause: 'stopped by a person' });
});

test('a restart does not invent a cause and ends at the last sign', () => {
  const got = attemptState({ startedAt: ago(9), lastSignAt: ago(3), unread: 0, evidence: [] }, { now: NOW, sourceOk: true, nextStartedAt: ago(1) });
  assert.deepEqual(got, { state: 'cut', reason: 'restarted', endedAt: ago(3), cause: null });
});

test('open and unknown attempts have no end', () => {
  for (const minutes of [1, 30, 300]) {
    const got = attemptState({ startedAt: ago(900), lastSignAt: ago(minutes), unread: 0, evidence: [] }, { now: NOW, sourceOk: true });
    assert.equal(got.endedAt, null);
  }
});

test('the limits can be changed', () => {
  const got = attemptState({ startedAt: ago(9), lastSignAt: ago(3), unread: 0, evidence: [] }, { now: NOW, sourceOk: true, quietAfter: MIN, lostAfter: 2 * MIN });
  assert.equal(got.state, 'unknown');
});

test('an agent has the state of its last attempt, unless one is still open', () => {
  assert.equal(agentState([]), 'unknown');
  assert.equal(agentState(['cut', 'done']), 'done');
  assert.equal(agentState(['done', 'cut']), 'cut');
  assert.equal(agentState(['quiet', 'done']), 'quiet');
  assert.equal(agentState(['running', 'quiet', 'done']), 'running');
  assert.equal(agentState(['done', 'unknown']), 'unknown');
  assert.equal(agentState(['unknown', 'done']), 'unknown');
  assert.equal(agentState(['partial', 'done']), 'done');
});
