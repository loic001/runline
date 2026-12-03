// The sync protocol between a machine and the coordinator: one JSON line in (a Report), one
// out (Orders, or a refusal). Versioned by `v`. Parsed here, at the boundary, into the shapes
// of types.js; whatever does not fit is refused whole, with words, never half read.
// Pure: no I/O, no clock.

import { ATTEMPT_KINDS, FAIL_KINDS, REQUEUE_WHYS, isSha, parseAttemptId } from './types.js';

export const PROTOCOL = 1;
export const MAX_LINE = 4 * 1024 * 1024; // one line, either way
export const MAX_LOG_CHUNK = 64 * 1024;
/** The longest agents.rules an order carries: readProject refuses a larger rules file. */
export const MAX_RULES = 64 * 1024;

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isMs = (v) => Number.isSafeInteger(v) && v >= 0;
const isName = (v) => typeof v === 'string' && /^[a-z0-9](?:[a-z0-9]|-(?!-)){0,15}$/.test(v) && !v.endsWith('-');
const isText = (v, most = 64 * 1024) => typeof v === 'string' && v.length <= most;
const words = (list) => Array.isArray(list) && list.every((w) => isText(w, 4096));

const frozen = (value) => {
  if (value && typeof value === 'object') {
    for (const inner of Object.values(value)) frozen(inner);
    Object.freeze(value);
  }
  return value;
};

/** The sha256 of the environment a suite ran in, as `suiteEnvId` writes it. */
const ENV_ID = /^[0-9a-f]{64}$/;

class Refused extends Error {}
const need = (ok, why) => {
  if (!ok) throw new Refused(why);
};

function failReason(raw) {
  need(isObject(raw) && FAIL_KINDS.includes(raw.kind), 'a failure without a known kind');
  if (raw.kind === 'exit') need(Number.isInteger(raw.code), 'an exit without its code');
  if (['tests-red', 'checks-red', 'red-merge', 'refused-merge'].includes(raw.kind)) need(isText(raw.output), `${raw.kind} without its output`);
  if (raw.kind === 'wrong-end') need(ATTEMPT_KINDS.includes(raw.of), 'a wrong end without the kind of its attempt');
  if (raw.kind === 'findings-after-fix') need(words(raw.findings), 'findings that are not a list of words');
  return structuredClone(raw);
}

function attemptReport(raw) {
  need(isObject(raw) && parseAttemptId(raw.id), 'an attempt without a valid id');
  const { id, state } = raw;
  switch (state) {
    case 'running':
      need(isMs(raw.startedAt) && (raw.head === null || isSha(raw.head)), `${id}: running needs startedAt and head`);
      return { id, state, startedAt: raw.startedAt, head: raw.head };
    case 'done':
      need(isMs(raw.endedAt) && isSha(raw.head), `${id}: done needs endedAt and head`);
      if (raw.tested === undefined) return { id, state, endedAt: raw.endedAt, head: raw.head };
      need(Array.isArray(raw.tested) && raw.tested.every((one) => isObject(one) && isText(one.command, 4096) && one.command.length > 0 && isSha(one.tree) && ENV_ID.test(one.env)),
        `${id}: tested is a list of { command, tree, env }`);
      return { id, state, endedAt: raw.endedAt, head: raw.head, tested: raw.tested.map(({ command, tree, env }) => ({ command, tree, env })) };
    case 'reviewed':
      need(isMs(raw.endedAt) && words(raw.findings), `${id}: reviewed needs endedAt and findings`);
      return { id, state, endedAt: raw.endedAt, findings: [...raw.findings] };
    case 'failed':
      need(isMs(raw.endedAt), `${id}: failed needs endedAt`);
      return { id, state, endedAt: raw.endedAt, reason: failReason(raw.reason) };
    case 'requeued':
      need(isMs(raw.endedAt) && REQUEUE_WHYS.includes(raw.why), `${id}: requeued needs endedAt and a known why`);
      return { id, state, endedAt: raw.endedAt, why: raw.why };
    default:
      throw new Refused(`${id}: an attempt state that is not known`);
  }
}

function usageSample(raw) {
  need(isObject(raw) && parseAttemptId(raw.attempt) && isMs(raw.at), 'a usage sample without attempt and at');
  need(raw.account === null || isText(raw.account, 64), 'a usage account that is not a word');
  return {
    attempt: raw.attempt, account: raw.account, at: raw.at,
    tokens: isObject(raw.tokens) ? raw.tokens : null,
    costUsd: Number.isFinite(raw.costUsd) ? raw.costUsd : null,
    window: isObject(raw.window) ? raw.window : null,
    limit: isObject(raw.limit) ? raw.limit : null,
  };
}

function logChunk(raw) {
  need(isObject(raw) && parseAttemptId(raw.attempt) && Number.isSafeInteger(raw.offset) && raw.offset >= 0 && isText(raw.text, MAX_LOG_CHUNK), 'a log chunk without attempt, offset and text');
  return { attempt: raw.attempt, offset: raw.offset, text: raw.text };
}

function line(text) {
  need(typeof text === 'string' && text.length <= MAX_LINE && !text.includes('\n'), 'not one line');
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Refused('not JSON');
  }
  need(isObject(raw), 'not an object');
  need(raw.v === PROTOCOL, `protocol ${String(raw.v).slice(0, 8)} is not known, this side speaks ${PROTOCOL}`);
  return raw;
}

/**
 * A report line, from the machine the forced command names (`machine`). A line that claims
 * another machine is refused: a key speaks for its own machine only.
 * @returns {{ ok: true, report: import('./types.js').Report } | { ok: false, why: string }}
 */
export function parseReport(text, machine) {
  try {
    const raw = line(text);
    need(raw.kind === 'report', 'not a report');
    need(raw.machine === machine, 'a report for another machine than the key');
    need(isMs(raw.sentAt), 'sentAt is missing');
    need(Array.isArray(raw.attempts) && Array.isArray(raw.usage) && Array.isArray(raw.logs), 'attempts, usage and logs are lists');
    return {
      ok: true,
      report: frozen({
        v: PROTOCOL, kind: 'report', machine, sentAt: raw.sentAt,
        metrics: isObject(raw.metrics) ? structuredClone(raw.metrics) : null,
        away: typeof raw.away === 'string' && raw.away ? raw.away.slice(0, 200) : null,
        attempts: raw.attempts.map(attemptReport),
        usage: raw.usage.map(usageSample),
        logs: raw.logs.map(logChunk),
      }),
    };
  } catch (error) {
    if (error instanceof Refused) return { ok: false, why: error.message };
    throw error;
  }
}

function spec(raw) {
  need(isObject(raw) && parseAttemptId(raw.id) && ATTEMPT_KINDS.includes(raw.kind), 'a spec without id or kind');
  need(isSha(raw.from) && isText(raw.repo, 1024) && isText(raw.rules, MAX_RULES) && Number.isSafeInteger(raw.timeLimitMs), `${raw.id}: a spec without from, repo, rules or timeLimitMs`);
  need((raw.branch === null) === (raw.kind === 'review'), `${raw.id}: a review has no branch, work and fix have one`);
  need(words(raw.folders) && words(raw.removeEnv) && words(raw.mergeEnv) && words(raw.blockHosts) && words(raw.protect), `${raw.id}: folders, removeEnv, mergeEnv, blockHosts, protect are lists`);
  need(Array.isArray(raw.numbers) && isObject(raw.tests) && isText(raw.tests.full, 1024), `${raw.id}: numbers and tests`);
  return structuredClone(raw);
}

/** @returns {{ ok: true, orders: import('./types.js').Orders } | { ok: false, why: string }} */
export function parseOrders(text, machine) {
  try {
    const raw = line(text);
    if (raw.kind === 'refused') return { ok: false, why: `the coordinator refused: ${String(raw.why).slice(0, 200)}` };
    need(raw.kind === 'orders' && raw.machine === machine && isMs(raw.at), 'not orders for this machine');
    need(Array.isArray(raw.run) && Array.isArray(raw.stop) && isObject(raw.ack), 'run, stop and ack');
    const ack = raw.ack;
    need(Array.isArray(ack.attempts) && Number.isSafeInteger(ack.usage) && Array.isArray(ack.logs), 'ack holds attempts, usage and logs');
    return {
      ok: true,
      orders: frozen({
        v: PROTOCOL, kind: 'orders', machine, at: raw.at,
        run: raw.run.map(spec),
        stop: raw.stop.map((s) => (need(parseAttemptId(s?.attempt) && REQUEUE_WHYS.includes(s.why), 'a stop without attempt and why'), { attempt: s.attempt, why: s.why })),
        ack: { attempts: [...ack.attempts], usage: ack.usage, logs: ack.logs.map((l) => ({ attempt: l.attempt, upTo: l.upTo })) },
        drain: isObject(raw.drain) ? { why: String(raw.drain.why) } : null,
      }),
    };
  } catch (error) {
    if (error instanceof Refused) return { ok: false, why: error.message };
    throw error;
  }
}

/** The one line a coordinator answers with when it refuses a report. */
export const refusal = (why) => JSON.stringify({ v: PROTOCOL, kind: 'refused', why });

/** The line of a Report or Orders: one line, no newline inside, as JSON.stringify gives. */
export const encode = (message) => JSON.stringify(message);
