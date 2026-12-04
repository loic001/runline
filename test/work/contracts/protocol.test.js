// The sync protocol (core/protocol.js): what a machine and the coordinator say to each other.
// Written with the shapes, not by a builder: both sides of part B and part C's reports hold to it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PROTOCOL, READS, encode, parseOrders, parseReport, refusal } from '../../../src/work/core/protocol.js';
import { ORDERS, REPORT } from '../fakes/messages.js';

test('a report and orders go through as one line each, read back as they were sent, in v2 and in v1', () => {
  assert.deepEqual([PROTOCOL, READS], [2, [1, 2]]);
  for (const v of [1, 2]) {
    const report = parseReport(encode({ ...REPORT, v }), 'beta');
    assert.equal(report.ok, true, report.why);
    assert.deepEqual(report.report, { ...REPORT, v });
    const orders = parseOrders(encode({ ...ORDERS, v }), 'beta');
    assert.equal(orders.ok, true, orders.why);
    assert.deepEqual(orders.orders, { ...ORDERS, v });
  }
  assert.ok(!encode(REPORT).includes('\n'));
});

test('v2: a failed attempt keeps its pushed head, the fix loop reasons are read whole, and an order carries agent, checks, research and found', () => {
  const failed = (reason, extra = {}) => parseReport(encode({ ...REPORT, v: 2, attempts: [{ id: 'atlas/billing/2.2/a1', state: 'failed', endedAt: 1, reason, ...extra }] }), 'beta');
  const head = 'a'.repeat(40);
  assert.deepEqual(failed({ kind: 'tests-red', output: 'red', command: 'npm test -w db' }, { head }).report.attempts[0], { id: 'atlas/billing/2.2/a1', state: 'failed', endedAt: 1, reason: { kind: 'tests-red', output: 'red', command: 'npm test -w db' }, head });
  assert.equal(failed({ kind: 'no-commit' }, { head: null }).report.attempts[0].head, undefined, 'a null head is no head');
  assert.match(failed({ kind: 'no-commit' }, { head: 'HEAD' }).why, /failed head/);
  assert.equal(failed({ kind: 'named-check-red', name: 'e2e', command: 'npm run e2e', output: '1 failed' }).ok, true);
  assert.match(failed({ kind: 'named-check-red', output: '1 failed' }).why, /named check without/);
  assert.equal(failed({ kind: 'conflict', onto: head, files: ['web/index.txt'] }).ok, true);
  assert.match(failed({ kind: 'conflict', files: ['web/index.txt'] }).why, /conflict without/);
  assert.equal(failed({ kind: 'conflict-unresolved', onto: head }).ok, true);
  assert.equal(failed({ kind: 'research-scope', files: ['web/index.txt'] }).ok, true);
  const evidence = [{ command: 'npm test -w db', code: 0, ms: 41000, head, tree: null, tail: 'ok' }];
  const done = parseReport(encode({ ...REPORT, attempts: [{ id: 'atlas/billing/2.2/a1', state: 'done', endedAt: 1, head, evidence }] }), 'beta');
  assert.deepEqual(done.report.attempts[0].evidence, evidence);
  assert.match(parseReport(encode({ ...REPORT, attempts: [{ id: 'atlas/billing/2.2/a1', state: 'done', endedAt: 1, head, evidence: [{ command: 'npm test' }] }] }), 'beta').why, /evidence is a list/);

  const spec = { ...ORDERS.run[0], agent: { name: 'careful', runner: 'claude', model: 'opus', effort: 'high', argv: ['claude', '-p', '{text}', '--model', 'opus'] }, checks: [{ name: 'e2e', command: 'npm run e2e' }], research: null, found: { cause: 'tests', command: 'npm test -w db', output: 'red' } };
  assert.deepEqual(parseOrders(encode({ ...ORDERS, v: 2, run: [spec] }), 'beta').orders.run[0], spec);
  for (const wrong of [{ agent: { name: 'careful', runner: 'claude', argv: [] } }, { checks: [{ name: 'e2e' }] }, { found: { cause: 'mood' } }, { research: 7 }]) {
    assert.equal(parseOrders(encode({ ...ORDERS, run: [{ ...ORDERS.run[0], ...wrong }] }), 'beta').ok, false, JSON.stringify(wrong));
  }
});

test('a key speaks for its own machine only, and a line of another version is refused whole', () => {
  assert.match(parseReport(encode(REPORT), 'alpha').why, /another machine/);
  assert.match(parseReport(encode({ ...REPORT, v: 3 }), 'beta').why, /protocol 3 is not known, this side speaks 2/);
  assert.match(parseReport('{"v":1', 'beta').why, /not JSON/);
  assert.match(parseReport(`${encode(REPORT)}\n{}`, 'beta').why, /one line/);
  assert.match(parseOrders(encode(ORDERS), 'alpha').why, /not orders for this machine/);
  assert.match(parseOrders(refusal('the state is locked'), 'beta').why, /refused: the state is locked/);
});

test('an attempt report that breaks its shape refuses the report', () => {
  const bad = (attempt) => parseReport(encode({ ...REPORT, attempts: [attempt] }), 'beta');
  assert.equal(bad({ id: 'atlas/billing/2.2/a1', state: 'done', endedAt: 1, head: null }).ok, false, 'done without a head');
  assert.equal(bad({ id: 'atlas/billing/2.2', state: 'running', startedAt: 1, head: null }).ok, false, 'an item id is not an attempt id');
  assert.equal(bad({ id: 'atlas/billing/2.2/a1', state: 'failed', endedAt: 1, reason: { kind: 'tired' } }).ok, false);
  assert.equal(bad({ id: 'atlas/billing/2.2/a1', state: 'requeued', endedAt: 1, why: 'bored' }).ok, false);
  assert.equal(bad({ id: 'atlas/billing/2.2/a1', state: 'merged', endedAt: 1 }).ok, false);
  const review = structuredClone(ORDERS);
  review.run[0] = { ...review.run[0], kind: 'review' };
  assert.match(parseOrders(encode(review), 'beta').why, /a review has no branch/);
});

test('orders carry the names the merge gives its suite, so a machine runs the full suite as the merge would', () => {
  assert.deepEqual(parseOrders(encode(ORDERS), 'beta').orders.run[0].mergeEnv, []);
  const without = structuredClone(ORDERS);
  delete without.run[0].mergeEnv;
  assert.match(parseOrders(encode(without), 'beta').why, /mergeEnv/);
});

test('both failures the coordinator writes, a refused merge and a wrong end, are known kinds with their shapes', () => {
  const one = (reason) => parseReport(encode({ ...REPORT, attempts: [{ id: 'atlas/billing/2.2/a1', state: 'failed', endedAt: 1, reason }] }), 'beta');
  assert.equal(one({ kind: 'refused-merge', output: 'not-ticked' }).ok, true);
  assert.equal(one({ kind: 'wrong-end', of: 'work' }).ok, true);
  assert.equal(one({ kind: 'refused-merge' }).ok, false, 'a refusal without its rules');
  assert.equal(one({ kind: 'wrong-end' }).ok, false, 'a wrong end without the kind it did not fit');
  assert.equal(one({ kind: 'wrong-end', of: 'nap' }).ok, false, 'a wrong end of no known kind');
});

test('what the parser gives is frozen, and says why a machine takes nothing now', () => {
  const { report } = parseReport(encode({ ...REPORT, away: 'on battery' }), 'beta');
  assert.equal(report.away, 'on battery');
  assert.ok(Object.isFrozen(report) && Object.isFrozen(report.attempts[0]));
  assert.throws(() => {
    report.attempts.push({});
  }, TypeError);
  assert.ok(Object.isFrozen(parseOrders(encode(ORDERS), 'beta').orders.run[0].tests));
});

test('a done attempt may say which tree its own run tested, with which command and in which environment; anything else in that list is refused', () => {
  const done = (tested) => ({ id: 'atlas/billing/2.2/a1', state: 'done', endedAt: 1, head: 'a'.repeat(40), ...(tested !== undefined && { tested }) });
  const read = (attempt) => parseReport(encode({ ...REPORT, attempts: [attempt] }), 'beta');
  const tested = [{ command: 'npm test', tree: 'c'.repeat(40), env: 'e'.repeat(64) }];
  assert.deepEqual(read(done(tested)).report.attempts[0].tested, tested);
  assert.equal(read(done()).report.attempts[0].tested, undefined, 'a runner that tested nothing it can prove says nothing');
  for (const wrong of [{}, [{ command: 'npm test' }], [{ command: '', tree: 'c'.repeat(40), env: 'e'.repeat(64) }], [{ command: 'npm test', tree: 'not a tree', env: 'e'.repeat(64) }], [{ command: 'npm test', tree: 'c'.repeat(40) }], [{ command: 'npm test', tree: 'c'.repeat(40), env: 'CI=1' }]]) {
    assert.equal(read(done(wrong)).ok, false, JSON.stringify(wrong));
  }
});
