// The runner table (runline-runners, docs/work-architecture.md "Runners"): one row per coding
// agent Runline knows, what its command line takes, and how its output is read. Nothing else in
// Runline names a runner. Pure. The rows' data is built; the builders of part P fill the readers.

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
 * What one line of an agent's output says, read with its runner's row: a usage sample, the text
 * of its last message when this line holds it, and a limit message with its reset when one is
 * read (Claude's `rate_limit_event`, Codex's "try again at", the limit words of design.md). 2.3.
 * @param {RunnerName} runner
 * @param {string} line
 * @param {{ attempt: string, at: number }} where
 * @returns {{ usage: import('./types.js').UsageSample | null, said: string | null, limit: { resetAt: number | null } | null }}
 */
export function readLine(runner, line, where) {
  throw new Error(`not built: 2.3 (readLine ${runner} ${where?.attempt})`);
}
