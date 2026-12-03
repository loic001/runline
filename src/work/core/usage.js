// Usage as a resource (part C, tasks 4.8 to 4.10). Pure. The stream's fields are provisional
// until task 4.1 records them on a real run; this file is the only one that knows them.

/** @typedef {import('./types.js').UsageSample} UsageSample */
/** @typedef {import('./types.js').Pace} Pace */

export const PACE = Object.freeze({ half: 80, none: 90 });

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
    if (typeof raw.result === 'string' && LIMIT_TEXT.test(raw.result)) sample.limit = { resetAt: ms(Number(raw.result.match(/\|(\d{9,13})\b/)?.[1])) };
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

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const count = (v) => (Number.isFinite(v) ? v : 0);
/** A reset time in seconds or milliseconds since 1970, as milliseconds; null when none. */
const ms = (v) => (Number.isFinite(v) && v > 0 ? (v < 1e12 ? v * 1000 : v) : null);
const LIMIT_TEXT = /usage limit|hit your limit|rate limit reached/i;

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
 * limit until its reset, the same steps on an api-key's monthly cap; unread when samples carry
 * no window and no limit was seen. 4.9.
 * @param {{ samples: UsageSample[], account: { label: string, kind: 'subscription' | 'api-key', monthlyCapUsd: number | null }, now: number }} input
 * @returns {Pace}
 */
export function pace(input) {
  throw new Error('not built: 4.9');
}

/**
 * Machines whose attempts report an account other than the one fleet.yaml declares: each is
 * drained with the reason, no account changed. 4.10.
 * @param {{ machine: string, declared: string | null, seen: (string | null)[] }[]} machines
 * @returns {{ machine: string, why: string }[]}
 */
export function wrongAccounts(machines) {
  throw new Error('not built: 4.10');
}
