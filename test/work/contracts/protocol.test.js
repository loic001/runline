// The sync protocol (core/protocol.js): what a machine and the coordinator say to each other.
// Written with the shapes, not by a builder: both sides of part B and part C's reports hold to it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PROTOCOL, encode, parseOrders, parseReport, refusal } from '../../../src/work/core/protocol.js';
import { ORDERS, REPORT } from '../fakes/messages.js';

test('a report and orders go through as one line each, read back as they were sent', () => {
  assert.equal(PROTOCOL, 1);
  const report = parseReport(encode(REPORT), 'beta');
  assert.equal(report.ok, true, report.why);
  assert.deepEqual(report.report, REPORT);
  const orders = parseOrders(encode(ORDERS), 'beta');
  assert.equal(orders.ok, true, orders.why);
  assert.deepEqual(orders.orders, ORDERS);
  assert.ok(!encode(REPORT).includes('\n'));
});

test('a key speaks for its own machine only, and a line of another version is refused whole', () => {
  assert.match(parseReport(encode(REPORT), 'alpha').why, /another machine/);
  assert.match(parseReport(encode({ ...REPORT, v: 2 }), 'beta').why, /protocol 2 is not known/);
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

test('what the parser gives is frozen, and says why a machine takes nothing now', () => {
  const { report } = parseReport(encode({ ...REPORT, away: 'on battery' }), 'beta');
  assert.equal(report.away, 'on battery');
  assert.ok(Object.isFrozen(report) && Object.isFrozen(report.attempts[0]));
  assert.throws(() => {
    report.attempts.push({});
  }, TypeError);
  assert.ok(Object.isFrozen(parseOrders(encode(ORDERS), 'beta').orders.run[0].tests));
});

test('a done attempt may say which tree its own run tested, and with which command; anything else in that list is refused', () => {
  const done = (tested) => ({ id: 'atlas/billing/2.2/a1', state: 'done', endedAt: 1, head: 'a'.repeat(40), ...(tested !== undefined && { tested }) });
  const read = (attempt) => parseReport(encode({ ...REPORT, attempts: [attempt] }), 'beta');
  const tested = [{ command: 'npm test', tree: 'c'.repeat(40) }];
  assert.deepEqual(read(done(tested)).report.attempts[0].tested, tested);
  assert.equal(read(done()).report.attempts[0].tested, undefined, 'a runner that tested nothing it can prove says nothing');
  for (const wrong of [{}, [{ command: 'npm test' }], [{ command: '', tree: 'c'.repeat(40) }], [{ command: 'npm test', tree: 'not a tree' }]]) {
    assert.equal(read(done(wrong)).ok, false, JSON.stringify(wrong));
  }
});
