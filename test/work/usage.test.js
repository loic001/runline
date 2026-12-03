// Usage as a resource (part C, src/work/core/usage.js). Pure. The stream lines here are the
// provisional shapes until task 4.1 records a real one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readStreamLine, totals } from '../../src/work/core/usage.js';
import { deepFreeze } from './contracts/harness.js';

const NOW = Date.UTC(2026, 0, 7, 12); // a Wednesday
const WHERE = deepFreeze({ attempt: 'atlas/billing/2.2/a1', at: NOW });
const read = (value) => readStreamLine(typeof value === 'string' ? value : JSON.stringify(value), WHERE);
const EMPTY = { attempt: WHERE.attempt, account: null, at: NOW, tokens: null, costUsd: null, window: null, limit: null };

test('the result line gives the tokens and the cost of the run', () => {
  const got = read({ type: 'result', subtype: 'success', total_cost_usd: 0.42, usage: { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 300, cache_creation_input_tokens: 40 } });
  assert.deepEqual(got, { ...EMPTY, tokens: { input: 10, output: 20, cacheRead: 300, cacheWrite: 40 }, costUsd: 0.42 });
});

test('a rate limit line gives the window, its percent and its reset; a refusal is a limit', () => {
  const resetsAt = Math.floor(NOW / 1000) + 3600;
  const info = { status: 'allowed_warning', resetsAt, rateLimitType: 'seven_day', utilization: 0.91 };
  assert.deepEqual(read({ type: 'rate_limit_event', rate_limit_info: info }), { ...EMPTY, window: { name: 'seven_day', percent: 91, resetAt: resetsAt * 1000 } });
  const refused = read({ type: 'rate_limit_event', rate_limit_info: { ...info, status: 'rejected', utilization: 1 } });
  assert.deepEqual(refused.limit, { resetAt: resetsAt * 1000 });
});

test('a limit message in the result text is a limit with its reset when it gives one', () => {
  assert.deepEqual(read({ type: 'result', is_error: true, result: 'Claude AI usage limit reached|1767790800' }).limit, { resetAt: 1767790800000 });
  assert.deepEqual(read({ type: 'result', is_error: true, result: "You've hit your limit · resets 3pm" }).limit, { resetAt: null });
});

test('the account the stream names, when it names one', () => {
  assert.equal(read({ type: 'system', subtype: 'init', account: 'spare' }).account, 'spare');
});

test('a line that says nothing of usage gives nothing, and odd fields give nulls, never a throw', () => {
  assert.equal(read('not json'), null);
  assert.equal(read({ type: 'assistant', message: { content: [{ type: 'text', text: 'hello' }] } }), null);
  assert.equal(read('[1,2]'), null);
  assert.deepEqual(read({ type: 'result', usage: 'many', total_cost_usd: 'free' }), EMPTY);
  assert.deepEqual(read({ type: 'rate_limit_event', rate_limit_info: { utilization: 'high' } }), EMPTY);
});

const s = (machine, account, at, costUsd, tokens = null) => ({ attempt: 'atlas/billing/2.2/a1', machine, account, at, tokens, costUsd, window: null, limit: null });

test('totals per account and machine for the day, the week and the month that hold now', () => {
  const day = Date.UTC(2026, 0, 7, 1);
  const monday = Date.UTC(2026, 0, 5, 0, 0);
  const sunday = Date.UTC(2026, 0, 4, 23, 59);
  const lastMonth = Date.UTC(2025, 11, 31, 23);
  const got = totals(deepFreeze([
    s('alpha', 'main', day, 1), s('alpha', 'main', day, 2), s('alpha', 'main', monday, 4), s('alpha', 'main', sunday, 8), s('alpha', 'main', lastMonth, 16),
    s('beta', 'main', day, 0.5), s('beta', 'spare', day, null, { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 }),
  ]), NOW);
  assert.deepEqual(got, [
    { account: 'main', machine: 'alpha', day: 3, week: 7, month: 15, unit: 'usd' },
    { account: 'main', machine: 'beta', day: 0.5, week: 0.5, month: 0.5, unit: 'usd' },
    { account: 'spare', machine: 'beta', day: 10, week: 10, month: 10, unit: 'tokens' },
  ]);
});

test('samples without cost or tokens add nothing', () => {
  assert.deepEqual(totals([s('alpha', 'main', NOW, null)], NOW), [{ account: 'main', machine: 'alpha', day: 0, week: 0, month: 0, unit: 'tokens' }]);
});
