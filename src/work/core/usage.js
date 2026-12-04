// Usage as a resource (part C, tasks 4.8 to 4.10). Pure. The stream's fields are provisional
// until task 4.1 records them on a real run; this file is the only one that knows them.

import { DEFAULT_RUNNER } from './runners.js';

/** @typedef {import('./types.js').UsageSample} UsageSample */
/** @typedef {import('./types.js').Pace} Pace */

export const PACE = Object.freeze({ half: 80, none: 90 });
/** How long a limit message without a reset time pauses its account: then one attempt tries. */
export const UNKNOWN_RESET_MS = 3_600_000;
/** The longest a limit pauses its account, whatever reset it names: the longest window is a week. */
export const MAX_PAUSE_MS = 8 * 86_400_000;

/**
 * One line of the agent's stream-json output: a usage sample, or null when it says nothing of
 * usage. Unknown fields give a sample with nulls, never a throw.
 * @param {string} line
 * @param {{ attempt: string, at: number }} where
 * @returns {UsageSample | null}
 */
export function readStreamLine(line, where) {
  let raw;
  try {
    raw = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isObject(raw)) return null;
  const sample = { attempt: where.attempt, account: null, at: where.at, tokens: null, costUsd: null, window: null, limit: null };
  if (raw.type === 'system' && raw.subtype === 'init') {
    if (typeof raw.account !== 'string' || !raw.account) return null;
    return { ...sample, account: raw.account.slice(0, 64) };
  }
  if (raw.type === 'result') {
    const u = raw.usage;
    if (isObject(u) && [u.input_tokens, u.output_tokens].every(Number.isFinite)) {
      sample.tokens = { input: u.input_tokens, output: u.output_tokens, cacheRead: count(u.cache_read_input_tokens), cacheWrite: count(u.cache_creation_input_tokens) };
    }
    if (Number.isFinite(raw.total_cost_usd)) sample.costUsd = raw.total_cost_usd;
    // the answer's words are the agent's, never a limit: only rate_limit_event says one
    return sample;
  }
  if (raw.type === 'rate_limit_event') {
    const info = isObject(raw.rate_limit_info) ? raw.rate_limit_info : {};
    const resetAt = ms(info.resetsAt);
    if (Number.isFinite(info.utilization)) {
      const percent = Math.round((info.utilization <= 1 ? info.utilization * 100 : info.utilization) * 10) / 10;
      sample.window = { name: typeof info.rateLimitType === 'string' ? info.rateLimitType.slice(0, 32) : 'window', percent, resetAt };
    }
    if (info.status === 'rejected') sample.limit = { resetAt };
    return sample;
  }
  return null;
}

/** The words of a limit message, any runner (design.md, "The runner table"). */
const LIMIT_WORDS = /\b(?:(?:usage|session|weekly|daily|monthly) limit|you['’]ve hit your\b[^.\n]{0,40}\blimit|rate limit (?:exceeded|reached)|rate[- ]limited|limit resets|quota exceeded|too many requests)\b/i;
/** Claude's "usage limit reached|<seconds>". */
const RESET_SECONDS = /\|(\d{10})\b/;
/** Codex's "try again at 3:05 PM.", on the machine's own clock. */
const TRY_AGAIN = /try again at (\d{1,2}):(\d{2})\s*([AP]M)?/i;

/**
 * A limit message in a text, with the reset it names, or null. The reset is read from Claude's
 * `|<seconds>` or Codex's "try again at h:mm", the next such time of the machine's clock from
 * `at`; else null, and pacing pauses an hour (UNKNOWN_RESET_MS). 2.3.
 * @param {string} text
 * @param {number} at
 * @returns {{ resetAt: number | null } | null}
 */
export function limitIn(text, at) {
  if (!LIMIT_WORDS.test(text)) return null;
  const seconds = text.match(RESET_SECONDS);
  if (seconds) return { resetAt: Number(seconds[1]) * 1000 };
  const again = text.match(TRY_AGAIN);
  if (!again) return { resetAt: null };
  const [, h, m, half] = again;
  const hours = half ? (Number(h) % 12) + (half.toUpperCase() === 'PM' ? 12 : 0) : Number(h);
  if (hours > 23 || Number(m) > 59) return { resetAt: null };
  const day = new Date(at);
  day.setHours(hours, Number(m), 0, 0);
  if (day.getTime() < at) day.setDate(day.getDate() + 1);
  return { resetAt: day.getTime() };
}

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const count = (v) => (Number.isFinite(v) ? v : 0);
/** A reset time in seconds or milliseconds since 1970, as milliseconds; null when none. */
const ms = (v) => (Number.isFinite(v) && v > 0 ? (v < 1e12 ? v * 1000 : v) : null);

const DAY = 86_400_000;

/** The start of the UTC day, the ISO week (Monday) and the month that hold `now`. */
function periods(now) {
  const date = new Date(now);
  const day = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  return { day, week: day - ((date.getUTCDay() + 6) % 7) * DAY, month: Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1) };
}

const tokensOf = (t) => (t ? t.input + t.output + t.cacheRead + t.cacheWrite : 0);

/**
 * Sums per account and per machine, for the day, the week and the month that hold `now` (UTC).
 * @param {(UsageSample & { machine: string })[]} samples
 * @param {number} now
 * @returns {{ account: string | null, machine: string, day: number, week: number, month: number, unit: 'usd' | 'tokens' }[]}  in USD where a cost is known, else tokens
 */
export function totals(samples, now) {
  const start = periods(now);
  const groups = new Map();
  for (const sample of samples) {
    const key = JSON.stringify([sample.account, sample.machine]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(sample);
  }
  const rows = [...groups.values()].map((group) => {
    const unit = group.some((g) => g.costUsd !== null) ? 'usd' : 'tokens';
    const row = { account: group[0].account, machine: group[0].machine, day: 0, week: 0, month: 0, unit };
    for (const g of group) {
      const amount = unit === 'usd' ? g.costUsd ?? 0 : tokensOf(g.tokens);
      for (const period of ['day', 'week', 'month']) if (g.at >= start[period]) row[period] += amount;
    }
    return row;
  });
  return rows.sort((a, b) => String(a.account).localeCompare(String(b.account)) || a.machine.localeCompare(b.machine));
}

/**
 * The pace of one account: half from 80 percent of a reported window, none from 90, paused at a
 * limit until its reset (an hour from the message when it names none, MAX_PAUSE_MS at most from
 * the sample, or from now for a sample dated later), the same steps on an api-key's monthly cap;
 * unread when samples carry no window and no limit is in force. A limit at or before `clearedAt`,
 * when a person cleared the pause, pauses nothing. 4.9.
 * @param {{ samples: UsageSample[], account: { label: string, kind: 'subscription' | 'api-key', monthlyCapUsd: number | null }, now: number, clearedAt?: number | null }} input
 * @returns {Pace}
 */
export function pace({ samples, account, now, clearedAt = null }) {
  const sorted = samples.toSorted((a, b) => a.at - b.at);
  const limited = sorted.findLast((sample) => sample.limit && (clearedAt === null || sample.at > clearedAt));
  if (limited) {
    const from = Math.min(limited.at, now);
    const resetAt = Math.min(limited.limit.resetAt ?? limited.at + UNKNOWN_RESET_MS, from + MAX_PAUSE_MS);
    if (resetAt > now) return { kind: 'paused', resetAt };
  }
  const windows = new Map();
  for (const { window } of sorted) if (window) windows.set(window.name, window);
  let read = windows.size > 0;
  if (account.kind === 'api-key' && account.monthlyCapUsd) {
    const { month } = periods(now);
    const date = new Date(now);
    const resetAt = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
    const spent = sorted.filter((s) => s.at >= month && s.costUsd !== null);
    if (spent.length) {
      read = true;
      const percent = Math.round((spent.reduce((sum, s) => sum + s.costUsd, 0) / account.monthlyCapUsd) * 1000) / 10;
      if (percent >= 100) return { kind: 'paused', resetAt };
      windows.set('month', { name: 'month', percent, resetAt });
    }
  }
  const worst = [...windows.values()].filter((w) => w.resetAt === null || w.resetAt > now).sort((a, b) => b.percent - a.percent)[0];
  if (worst?.percent >= PACE.none) return { kind: 'none', percent: worst.percent, window: worst.name, resetAt: worst.resetAt };
  if (worst?.percent >= PACE.half) return { kind: 'half', percent: worst.percent, window: worst.name };
  return read ? { kind: 'free' } : { kind: 'unread' };
}

/**
 * Machines whose attempts report an account other than the one fleet.yaml declares for the runner
 * that ran them: each is drained with the reason, no account changed. The default runner's are
 * said as before; another runner's are named. 4.10; runline-runners 2.4.
 * @param {{ machine: string, held: Partial<Record<import('./types.js').RunnerName, string>>, seen: { runner: import('./types.js').RunnerName, account: string | null }[] }[]} machines
 *   `held`: the machine's account of each runner (accountsOf); `seen`: what its attempts reported, with their runner
 * @returns {{ machine: string, why: string }[]}
 */
export function wrongAccounts(machines) {
  const out = [];
  for (const { machine, held, seen } of machines) {
    const wrong = new Map();
    for (const { runner, account } of seen) {
      if (account === null || account === (held[runner] ?? null)) continue;
      if (!wrong.has(runner)) wrong.set(runner, new Set());
      wrong.get(runner).add(account);
    }
    const said = [...wrong].map(([runner, accounts]) => `its ${runner === DEFAULT_RUNNER ? '' : `${runner} `}attempts report the account ${[...accounts].join(', ')}, fleet.yaml declares ${held[runner] ?? 'none'}`);
    if (said.length) out.push({ machine, why: `${said.join('; ')}: drained, no account changed` });
  }
  return out;
}
