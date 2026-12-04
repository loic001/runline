// Usage as a resource (part C, src/work/core/usage.js). Pure. The stream lines here are the
// provisional shapes until task 4.1 records a real one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_PAUSE_MS, limitIn, pace, readStreamLine, totals, wrongAccounts } from '../../src/work/core/usage.js';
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

test('words in the agent\'s answer are never a limit: only the structured event is', () => {
  const answer = read({ type: 'result', result: 'Done. The handler now answers 429 with "rate limit reached" and the task is ticked.', usage: { input_tokens: 1, output_tokens: 1 }, total_cost_usd: 0.1 });
  assert.equal(answer.limit, null);
  assert.equal(read({ type: 'result', is_error: true, result: 'Claude AI usage limit reached|1767790800' }).limit, null);
});

test('a limit pauses its account 8 days at most, whatever reset the event or the machine names', () => {
  const far = read({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: 9999999999 } });
  assert.deepEqual(far.limit, { resetAt: 9999999999000 }, 'the sample keeps what was said');
  const account = { label: 'main', kind: 'subscription', monthlyCapUsd: null };
  assert.deepEqual(pace({ samples: [{ ...far, account: 'main' }], account, now: NOW + 60_000 }), { kind: 'paused', resetAt: NOW + MAX_PAUSE_MS });
  assert.equal(MAX_PAUSE_MS, 8 * 86_400_000);
  assert.notEqual(pace({ samples: [{ ...far, account: 'main' }], account, now: NOW + 20 * 86_400_000 }).kind, 'paused', 'read 20 days later, the pause is over');
  // a sample dated in the future is capped from now, not from its date
  assert.deepEqual(pace({ samples: [{ ...far, account: 'main', at: NOW + 365 * 86_400_000 }], account, now: NOW }), { kind: 'paused', resetAt: NOW + MAX_PAUSE_MS });
});

test('a pause a person cleared is over: only a limit after the clear pauses again', () => {
  const account = { label: 'main', kind: 'subscription', monthlyCapUsd: null };
  const limited = { ...EMPTY, account: 'main', at: NOW - 60_000, limit: { resetAt: NOW + 3_600_000 } };
  assert.equal(pace({ samples: [limited], account, now: NOW }).kind, 'paused');
  assert.equal(pace({ samples: [limited], account, now: NOW, clearedAt: NOW - 1000 }).kind, 'unread');
  assert.equal(pace({ samples: [limited, { ...limited, at: NOW - 500 }], account, now: NOW, clearedAt: NOW - 1000 }).kind, 'paused');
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

// ---------------------------------------------------------------- pacing (4.9)

const MAIN = deepFreeze({ label: 'main', kind: 'subscription', monthlyCapUsd: null });
const CAPPED = deepFreeze({ label: 'spare', kind: 'api-key', monthlyCapUsd: 400 });
const u = (more) => ({ attempt: 'atlas/billing/2.2/a1', account: 'main', at: NOW - 60_000, tokens: null, costUsd: null, window: null, limit: null, ...more });
const week = (percent, resetAt = NOW + 86_400_000) => ({ name: 'seven_day', percent, resetAt });
const paceOf = (samples, account = MAIN) => pace(deepFreeze({ samples, account, now: NOW }));

test('80 percent of a window halves the slots, 90 starts nothing and says until when', () => {
  assert.deepEqual(paceOf([u({ window: week(79.9) })]), { kind: 'free' });
  assert.deepEqual(paceOf([u({ window: week(80) })]), { kind: 'half', percent: 80, window: 'seven_day' });
  assert.deepEqual(paceOf([u({ window: week(91) })]), { kind: 'none', percent: 91, window: 'seven_day', resetAt: NOW + 86_400_000 });
});

test('the newest sample of each window counts, the worst window wins, and a window past its reset is gone', () => {
  const samples = [u({ at: NOW - 9_000, window: week(95) }), u({ at: NOW - 5_000, window: week(40) }), u({ at: NOW - 4_000, window: { name: 'five_hour', percent: 85, resetAt: NOW + 1 } })];
  assert.deepEqual(paceOf(samples), { kind: 'half', percent: 85, window: 'five_hour' });
  assert.deepEqual(paceOf([u({ window: week(97, NOW - 1) })]), { kind: 'free' });
});

test('a limit pauses until its reset; a limit without a reset pauses an hour from when it was seen', () => {
  assert.deepEqual(paceOf([u({ window: week(50) }), u({ at: NOW - 10, limit: { resetAt: NOW + 7_200_000 } })]), { kind: 'paused', resetAt: NOW + 7_200_000 });
  assert.deepEqual(paceOf([u({ at: NOW - 60_000, limit: { resetAt: null } })]), { kind: 'paused', resetAt: NOW - 60_000 + 3_600_000 });
  assert.deepEqual(paceOf([u({ at: NOW - 3_600_000, limit: { resetAt: null } })]), { kind: 'unread' });
});

test('without any usage field the pace is unread, and only a limit message pauses it', () => {
  assert.deepEqual(paceOf([]), { kind: 'unread' });
  assert.deepEqual(paceOf([u({ costUsd: 3 })]), { kind: 'unread' });
  assert.equal(paceOf([u({}), u({ limit: { resetAt: NOW + 1 } })]).kind, 'paused');
});

test('an API key takes the same steps on its monthly cap, and pauses at the cap until the month turns', () => {
  const spent = (usd) => [u({ account: 'spare', costUsd: usd }), u({ account: 'spare', at: Date.UTC(2025, 11, 31), costUsd: 1000 })];
  const nextMonth = Date.UTC(2026, 1, 1);
  assert.deepEqual(paceOf(spent(100), CAPPED), { kind: 'free' });
  assert.deepEqual(paceOf(spent(330), CAPPED), { kind: 'half', percent: 82.5, window: 'month' });
  assert.deepEqual(paceOf(spent(370), CAPPED), { kind: 'none', percent: 92.5, window: 'month', resetAt: nextMonth });
  assert.deepEqual(paceOf(spent(400), CAPPED), { kind: 'paused', resetAt: nextMonth });
});

// ---------------------------------------------------------------- one account per machine (4.10)

test('a machine whose attempts report another account than its declared one is drained, and the status says why', () => {
  const claude = (account) => ({ runner: 'claude', account });
  const machines = deepFreeze([
    { machine: 'alpha', held: { claude: 'main' }, seen: [claude('main'), claude(null), claude('main')] },
    { machine: 'beta', held: { claude: 'main' }, seen: [claude(null), claude('spare'), claude('main'), claude('spare')] },
    { machine: 'laptop', held: {}, seen: [claude('main')] },
    { machine: 'viewer', held: {}, seen: [] },
  ]);
  assert.deepEqual(wrongAccounts(machines), [
    { machine: 'beta', why: 'its attempts report the account spare, fleet.yaml declares main: drained, no account changed' },
    { machine: 'laptop', why: 'its attempts report the account main, fleet.yaml declares none: drained, no account changed' },
  ]);
});

test('2.4: an account is compared with the machine\'s account of the runner its attempt ran', () => {
  const machines = deepFreeze([
    { machine: 'alpha', held: { claude: 'main', codex: 'team' }, seen: [{ runner: 'claude', account: 'main' }, { runner: 'codex', account: 'team' }] },
    { machine: 'beta', held: { claude: 'main', codex: 'team' }, seen: [{ runner: 'codex', account: 'main' }] },
  ]);
  assert.deepEqual(wrongAccounts(machines), [
    { machine: 'beta', why: 'its codex attempts report the account main, fleet.yaml declares team: drained, no account changed' },
  ]);
});

test('2.3: the limit words of the design are a limit; the reset is the one said, else none', () => {
  for (const words of ['Claude AI usage limit reached', 'session limit', 'Weekly limit reached', 'daily limit', 'monthly limit', "You've hit your limit", 'you’ve hit your weekly usage limit', 'Rate limit exceeded', 'rate limit reached', 'rate-limited', 'rate limited by the server', 'limit resets at 5pm', 'Quota exceeded', 'HTTP 429 Too Many Requests']) {
    assert.ok(limitIn(words, NOW), words);
  }
  for (const words of ['the rate limiter is done', 'a limit of 20 rows', 'no quota here', 'requests: too many to list']) assert.equal(limitIn(words, NOW), null, words);
  assert.deepEqual(limitIn('usage limit reached|1767790800', NOW), { resetAt: 1767790800000 });
  const at305 = new Date(NOW);
  at305.setHours(15, 5, 0, 0);
  const expected = at305.getTime() >= NOW ? at305.getTime() : at305.getTime() + 86_400_000;
  assert.deepEqual(limitIn('usage limit, try again at 3:05 PM.', NOW), { resetAt: expected });
  assert.deepEqual(limitIn('quota exceeded', NOW), { resetAt: null });
});
