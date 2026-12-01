// What leaves the server: redacted text, and a stream without the long texts.

import { isId } from '../core/schema.js';
import { redact } from '../redact.js';

const NAMES = /^(?:id|gone|\w+Ids?)$/; // what holds ids

/** The same message with every text redacted. Ids stay, or links would break. */
export function safe(value, ids = false) {
  if (typeof value === 'string') return ids && isId(value) ? value : redact(value);
  if (Array.isArray(value)) return value.map((v) => safe(v, ids));
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, safe(v, ids || NAMES.test(key))]));
}

/** Lists of the state without what only the agent's detail shows. */
export function light(lists) {
  if (!lists.attempts) return lists;
  const attempts = lists.attempts.map(({ asked, files, ...attempt }) => ({
    ...attempt, evidence: attempt.evidence.map(({ summary, sections, ...e }) => e),
  }));
  return { ...lists, attempts };
}
