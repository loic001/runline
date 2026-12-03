// Attempt logs on the coordinator (part C, task 4.7): chunks arrive in reports, stored by offset
// so a resend is kept once, read back by attempt after redaction, pruned after 30 days. Offsets
// count characters of the log as the machine's runner wrote it (already redacted line by line).
import { LOG_KEEP_MS } from './core/types.js';
import { redact } from '../redact.js';

const ends = (rows) => {
  const out = new Map();
  for (const row of rows) out.set(row.attempt, Math.max(out.get(row.attempt) ?? 0, row.offset + row.text.length));
  return out;
};

/**
 * @param {import('./core/types.js').State} state
 * @param {string} machine
 * @param {import('./core/types.js').LogChunk[]} chunks  only those of an attempt row on `machine` are kept
 * @param {number} now
 * @returns {{ attempt: string, upTo: number }[]}  what to ack, per attempt
 */
export function storeLogs(state, machine, chunks, now) {
  // a machine writes only the logs of the attempts placed on it: any other chunk is dropped, not acked
  const own = chunks.filter((c) => state.get('attempts', c.attempt)?.machine === machine);
  if (!own.length) return [];
  const attempts = new Set(own.map((c) => c.attempt));
  return state.transaction(() => {
    const stored = ends(state.list('logs', (row) => attempts.has(row.attempt)));
    for (const { attempt, offset, text } of own) {
      const end = stored.get(attempt) ?? 0;
      if (offset + text.length <= end) continue;
      const from = Math.max(offset, end);
      state.append('logs', { attempt, machine, offset: from, text: text.slice(from - offset), at: now });
      stored.set(attempt, offset + text.length);
    }
    return [...attempts].map((attempt) => ({ attempt, upTo: stored.get(attempt) ?? 0 }));
  });
}

const missing = (n) => `[runline: ${n} characters of the log are missing]\n`;

/**
 * The whole log of an attempt, redacted (src/redact.js), or null when none was kept.
 * @param {import('./core/types.js').State} state
 * @param {string} attempt
 * @returns {string | null}
 */
export function readLog(state, attempt) {
  const rows = state.list('logs', (row) => row.attempt === attempt).sort((a, b) => a.offset - b.offset);
  if (!rows.length) return null;
  let text = '';
  let end = 0;
  for (const row of rows) {
    if (row.offset > end) text += missing(row.offset - end);
    text += row.text.slice(Math.max(0, end - row.offset));
    end = Math.max(end, row.offset + row.text.length);
  }
  return redact(text);
}

/** Drops chunks older than LOG_KEEP_MS. Gives how many. */
export function pruneLogs(state, now) {
  return state.prune('logs', now - LOG_KEEP_MS);
}
