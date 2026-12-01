// The state of an attempt, from evidence only.
//
//   done, partial, blocked  a result was recorded (done also needs a proof)
//   cut      it positively ended without a result: a recorded stop, or a newer
//            attempt of the same agent that began after its last sign
//   running  a sign in the last `quietAfter`
//   quiet    no sign for a while, nothing says it ended
//   unknown  nothing honest can be said
//
// Silence alone never becomes cut, and nothing but a result becomes done.

const MINUTE = 60_000;
export const LIMITS = Object.freeze({
  quietAfter: 5 * MINUTE,
  lostAfter: 60 * MINUTE,
  // Lines written this soon after an end belong to that end.
  settle: 15_000,
  // Tolerated clock difference.
  skew: MINUTE,
});

const CAUTION = ['blocked', 'partial', null, 'done']; // least green first

export function attemptState(attempt, context) {
  const { now, sourceOk, nextStartedAt = null, quietAfter, lostAfter, settle, skew } = { ...LIMITS, ...context };
  const { startedAt, lastSignAt, evidence, unread } = attempt;
  const sign = startedAt === null && lastSignAt === null ? null : Math.max(startedAt ?? -Infinity, lastSignAt ?? -Infinity);
  const say = (state, reason, endedAt = null, cause = null) => ({ state, reason, endedAt, cause });

  // An end followed by more work is not the end.
  const ends = evidence.filter((e) => e.at === null || sign === null || sign - e.at <= settle);

  const result = lastResult(ends.filter((e) => e.kind === 'result'));
  if (result) {
    if (result.outcome === null) return say('unknown', 'no-outcome');
    if (result.outcome === 'done') {
      if (unread) return say('unknown', 'unread-evidence');
      if (!result.proof?.trim()) return say('unknown', 'no-proof');
    }
    return say(result.outcome, 'result', result.at ?? sign);
  }

  const stops = ends.filter((e) => e.kind === 'stopped');
  if (stops.length) {
    const stop = stops.find((e) => e.cause) ?? stops[0];
    return say('cut', 'stopped', stop.at ?? sign, stop.cause);
  }
  if (nextStartedAt !== null && sign !== null && nextStartedAt >= sign) return say('cut', 'restarted', sign);

  if (unread) return say('unknown', 'unread-evidence');
  if (!sourceOk) return say('unknown', 'source-error');
  if (sign === null) return say('unknown', 'no-sign');
  const age = now - sign;
  if (age < -skew) return say('unknown', 'clock');
  if (age <= quietAfter) return say('running', 'recent-sign');
  if (age <= lostAfter) return say('quiet', 'no-recent-sign');
  return say('unknown', 'long-silence');
}

/** The latest result. Where the order cannot be known, the least green. */
function lastResult(results) {
  const latest = Math.max(...results.map((e) => e.at ?? -Infinity));
  return results
    .filter((e) => e.at === null || e.at === latest)
    .sort((a, b) => CAUTION.indexOf(a.outcome) - CAUTION.indexOf(b.outcome) || Boolean(a.proof?.trim()) - Boolean(b.proof?.trim()))[0];
}

/** States of an agent's attempts, oldest first. */
export function agentState(states) {
  for (const open of ['running', 'quiet']) if (states.includes(open)) return open;
  const last = states.at(-1) ?? 'unknown';
  return last === 'done' && states.includes('unknown') ? 'unknown' : last;
}
