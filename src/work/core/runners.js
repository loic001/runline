// The runner table (runline-runners, docs/work-architecture.md "Runners"): one row per coding
// agent Runline knows, what its command line takes, and how its output is read. Nothing else in
// Runline names a runner. Pure.

import { limitIn, readStreamLine } from './usage.js';

/** @typedef {import('./types.js').RunnerName} RunnerName */
/** @typedef {import('./types.js').Agent} Agent */

/**
 * By runner: its command line (`{text}` the instructions, `{file}` their path, `{model}` and
 * `{effort}` the agent's; a part with no value is left out with its flag), whether it takes a
 * model and an effort, whether it needs an account of its own runner on the machine, and whether
 * its readers were checked on a recorded real run (`read`), are not yet (`unread`, pacing pauses
 * at the first limit message), or have nothing to read (`none`).
 */
export const RUNNERS = Object.freeze({
  claude: Object.freeze({ line: 'claude -p {text} --model {model} --effort {effort} --output-format stream-json --verbose', model: true, effort: true, account: true, readers: 'read' }),
  codex: Object.freeze({ line: 'codex exec --json --model {model} -c model_reasoning_effort={effort} {text}', model: true, effort: true, account: true, readers: 'unread' }),
  opencode: Object.freeze({ line: 'opencode run --model {model} {text}', model: true, effort: false, account: true, readers: 'unread' }),
  script: Object.freeze({ line: null, model: false, effort: false, account: false, readers: 'none' }),
});

/** The efforts a runner that takes one may be given. */
export const EFFORTS = Object.freeze(['low', 'medium', 'high', 'xhigh', 'max']);

/** The runners, in the order of the table. */
export const RUNNER_NAMES = Object.freeze(Object.keys(RUNNERS));

/** The runner of an agent that names none: `agents.command`, or the default line, is read as Claude's. */
export const DEFAULT_RUNNER = 'claude';

/**
 * The argument list of an agent, from its runner's row or its own `command`: split on spaces, no
 * shell; `{model}` and `{effort}` filled, a part with no value left out with its flag; `{file}` and
 * `{text}` left for the machine (with neither, the machine adds the file last, as today). 2.1.
 * @param {Agent} agent
 * @returns {string[]}
 */
export function argvOf(agent) {
  const values = { model: agent.model, effort: agent.effort };
  const words = (agent.command ?? RUNNERS[agent.runner].line).trim().split(/\s+/);
  const out = [];
  for (const word of words) {
    const empty = [...word.matchAll(/\{(model|effort)\}/g)].some(([, name]) => !values[name]);
    if (!empty) {
      out.push(word.replace(/\{(model|effort)\}/g, (_, name) => values[name]));
      continue;
    }
    // the flag before a value left out goes with it: `--model {model}`, `-c model_reasoning_effort={effort}`
    if (!word.startsWith('-') && out.at(-1)?.startsWith('-')) out.pop();
  }
  return out;
}

/**
 * The account of each runner a machine holds, by runner: an account without `runner` is Claude's.
 * The one place that knows that default. 2.4.
 * @param {{ accounts: Record<string, { runner?: RunnerName }> }} fleet
 * @param {{ accounts: string[] }} machine  the labels fleet.yaml lists for it
 * @returns {Partial<Record<RunnerName, string>>}
 */
export function accountsOf(fleet, machine) {
  return Object.fromEntries(machine.accounts.filter((label) => Object.hasOwn(fleet.accounts, label)).map((label) => [fleet.accounts[label].runner ?? DEFAULT_RUNNER, label]));
}

/**
 * The runners a fleet can place an attempt of: those of the accounts its machines that take work
 * hold, and `script`, which needs none. A paused account still counts: its work waits.
 * @param {{ accounts: Record<string, { runner?: RunnerName }>, machines: { accounts: string[], slots?: number, work?: boolean }[] }} fleet
 * @returns {Set<RunnerName>}
 */
export function placeableRunners(fleet) {
  const working = fleet.machines.filter((m) => m.work !== false && (m.slots ?? 0) > 0);
  return new Set([...RUNNER_NAMES.filter((runner) => !RUNNERS[runner].account), ...working.flatMap((m) => Object.keys(accountsOf(fleet, m)))]);
}

/**
 * What one line of an agent's output says, read with its runner's row: a usage sample, the text
 * of its last message when this line holds it, and a limit message with its reset when one is
 * read (Claude's `rate_limit_event`, Codex's "try again at", the limit words of design.md). A limit
 * is also a usage sample, so pacing pauses its account. A line printed on stderr says a limit only. 2.3.
 * @param {RunnerName} runner
 * @param {string} line
 * @param {{ attempt: string, at: number }} where
 * @param {'stdout' | 'stderr'} [stream]
 * @returns {{ usage: import('./types.js').UsageSample | null, said: string | null, limit: { resetAt: number | null } | null }}
 */
export function readLine(runner, line, where, stream = 'stdout') {
  // a line on stderr is the command's own: read for the limit words only, never a message or usage
  const got = stream === 'stdout' ? READERS[runner](line, where) : RUNNERS[runner].readers === 'none' ? {} : { limit: limitIn(line, where.at) };
  const limit = got.usage?.limit ?? got.limit ?? null;
  if (!limit) return { usage: got.usage ?? null, said: got.said ?? null, limit: null };
  const usage = got.usage ?? { attempt: where.attempt, account: null, at: where.at, tokens: null, costUsd: null, window: null, limit: null };
  return { usage: { ...usage, limit }, said: got.said ?? null, limit };
}

const parsed = (line) => {
  try {
    const value = JSON.parse(line);
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
};
const text = (v) => (typeof v === 'string' ? v : null);

/**
 * By runner, one line read. Claude's are checked on a real run (task 4.1 of runline-work). Codex's
 * and OpenCode's are not (`unread` until 2.5): they fail closed, any line with the limit words is
 * a limit, their own words included, and no reset is guessed beyond the time the line names.
 */
const READERS = {
  claude(line, where) {
    const raw = parsed(line);
    // a plain line is a scripted agent's words (agents.command): said, never a limit
    if (!raw) return { said: line };
    const usage = readStreamLine(line, where);
    if (raw.type !== 'result') return { usage };
    const said = text(raw.result);
    // the answer's words are the agent's; an error result is the command's own message
    return { usage, said, limit: raw.is_error === true && said ? limitIn(said, where.at) : null };
  },
  codex(line, where) {
    const raw = parsed(line);
    if (!raw) return { said: line, limit: limitIn(line, where.at) };
    const item = raw.type === 'item.completed' && typeof raw.item === 'object' && raw.item !== null ? raw.item : null;
    const said = item?.type === 'agent_message' ? text(item.text) : null;
    const error = raw.type === 'error' ? text(raw.message) : raw.type === 'turn.failed' ? text(raw.error?.message) : null;
    const u = raw.type === 'turn.completed' ? raw.usage : null;
    const tokens = u && typeof u === 'object' && [u.input_tokens, u.output_tokens].every(Number.isFinite)
      ? { input: u.input_tokens, output: u.output_tokens, cacheRead: Number.isFinite(u.cached_input_tokens) ? u.cached_input_tokens : 0, cacheWrite: 0 }
      : null;
    const usage = tokens ? { attempt: where.attempt, account: null, at: where.at, tokens, costUsd: null, window: null, limit: null } : null;
    const words = [said, error].filter(Boolean).join('\n');
    return { usage, said, limit: words ? limitIn(words, where.at) : null };
  },
  opencode(line, where) {
    // `opencode run` prints its answer as text: every line is said, and read for a limit
    return parsed(line) ? {} : { said: line, limit: limitIn(line, where.at) };
  },
  script() {
    return {};
  },
};
