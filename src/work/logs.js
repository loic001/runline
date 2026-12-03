// Attempt logs on the coordinator (part C, task 4.7): chunks arrive in reports, stored by offset
// so a resend is kept once, read back by attempt after redaction, pruned after 30 days.

/**
 * @param {import('./core/types.js').State} state
 * @param {string} machine
 * @param {import('./core/types.js').LogChunk[]} chunks
 * @param {number} now
 * @returns {{ attempt: string, upTo: number }[]}  what to ack, per attempt
 */
export function storeLogs(state, machine, chunks, now) {
  throw new Error('not built: 4.7');
}

/**
 * The whole log of an attempt, redacted (src/redact.js), or null when none was kept.
 * @param {import('./core/types.js').State} state
 * @param {string} attempt
 * @returns {string | null}
 */
export function readLog(state, attempt) {
  throw new Error('not built: 4.7');
}

/** Drops chunks older than LOG_KEEP_MS. Gives how many. */
export function pruneLogs(state, now) {
  throw new Error('not built: 4.7');
}
