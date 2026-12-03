// `runline work ctl <verb> [--item|--machine|--project|--stage|--commit ...]` (part D, task 5.3).
// Appends a Request to the state, then waits until the coordinator applied or refused it, and
// prints the result. Only the coordinator applies requests, in seq order, so two sessions at once
// are applied one after the other and each sees the other's in `log`.

/**
 * Who asked: `--as <name>` from the forced command of a person's key, RUNLINE_ATTEMPT from an
 * attempt's environment (always wins), else the session's user name.
 * @param {string[]} argv
 * @param {Record<string, string | undefined>} env
 * @returns {import('./core/types.js').Caller}
 */
export function callerOf(argv, env) {
  throw new Error('not built: 5.3');
}

/**
 * Appends a request. Gives its seq.
 * @param {import('./core/types.js').State} state
 * @param {{ caller: import('./core/types.js').Caller, verb: string, args: Record<string, string> }} request
 * @param {number} now
 * @returns {number}
 */
export function submit(state, request, now) {
  throw new Error('not built: 5.3');
}

/**
 * Called by the coordinator's tick: applies pending requests in seq order through
 * core/ctl-rules.js decide, writes their effects and their life. Run twice, applies each once.
 * @param {import('./core/types.js').State} state
 * @param {(now: number) => import('./core/ctl-rules.js').CtlView} viewAt
 * @param {number} now
 * @returns {void}
 */
export function applyRequests(state, viewAt, now) {
  throw new Error('not built: 5.3');
}

/** Gives the exit code: 0 applied, 1 refused, 2 a request it does not understand. */
export async function runCtl(args, io) {
  throw new Error('not built: 5.3');
}
