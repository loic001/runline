// The attempt runner (part C, tasks 4.2, 4.3, 4.5, 4.7, 5b.6): on a machine, runs one agent for
// one AttemptSpec. A worktree of `spec.from` under the machine's folder, the instructions in a
// file, stdin closed, the environment without `removeEnv`, the time limit, the stream kept as the
// log. When the agent ends, the runner itself runs the owned tests and the project's checks and
// reads git: done only with a new commit, the task ticked in it, tests and checks green, the
// branch pushed. What the agent says is never proof.

/**
 * What the machine agent (part B) holds of the runner.
 * @typedef {object} Runner
 * @property {(spec: import('./core/types.js').AttemptSpec) => void} start   the same id twice starts once; an id it ever started is never started again
 * @property {(id: string, why: import('./core/types.js').RequeueWhy) => void} stop  the agent is ended, the attempt reports requeued with that why
 * @property {() => import('./core/types.js').AttemptReport[]} report   every attempt not yet forgotten, its last state
 * @property {() => import('./core/types.js').UsageSample[]} usage      samples not yet forgotten
 * @property {() => import('./core/types.js').LogChunk[]} logs          log chunks not yet forgotten, 64 KB each at most
 * @property {(ack: import('./core/types.js').Orders['ack']) => void} forget  drop what the coordinator acked
 * @property {() => string[]} running   ids whose agent or checks still run
 */

/**
 * @typedef {object} RunnerDeps
 * @property {import('./core/types.js').Clock} clock
 * @property {string} folder        where worktrees, instructions and logs live on this machine
 * @property {Record<string, string>} env   this machine's environment; removeEnv is applied to a copy
 * @property {typeof import('node:child_process').spawn} [spawn]
 * @property {typeof import('./git.js').git} [git]
 */

/**
 * @param {RunnerDeps} deps
 * @returns {Runner}
 */
export function createRunner(deps) {
  throw new Error('not built: 4.2');
}

/**
 * The agent's argument list for a spec. `spec.command` null: the real agent,
 * `claude -p {text} --output-format stream-json --verbose`. A project's command is split on
 * spaces, no shell; `{file}` becomes the instructions file, `{text}` its text; with neither, the
 * file is added last. RUNLINE_INSTRUCTIONS and RUNLINE_ATTEMPT are set in its environment. 5b.6.
 * @param {string | null} command
 * @param {{ file: string, text: string }} instructions
 * @returns {string[]}
 */
export function agentArgs(command, instructions) {
  throw new Error('not built: 5b.6');
}
