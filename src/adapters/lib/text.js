import { createHash } from 'node:crypto';
import { redact } from '../../redact.js';

/** A name that tells nothing about what it names. */
export const opaque = (...parts) => createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 16);

/** Free text made safe to show, or null when there is none. */
export function clean(text, max = 300) {
  if (typeof text !== 'string') return null;
  // Cut before the search too: a text of many megabytes is not worth it.
  const out = redact(strip(text.slice(0, max + 100_000))).trim();
  return !out ? null : out.length > max ? `${out.slice(0, max - 1)}…` : out;
}

/** Without terminal colours and control characters. */
const strip = (text) => text.replace(/\u001b\[[0-9;?]{0,20}[A-Za-z]/g, '').replace(/[\u0000-\u0008\u000b-\u001f\u007f‪-‮⁦-⁩]/g, '');

export const firstLine = (text, max) => clean(typeof text === 'string' ? text.trim().split('\n', 1)[0] : null, max);
