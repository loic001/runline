import { createHash } from 'node:crypto';
import { redact } from '../../redact.js';

/** A name that tells nothing about what it names. */
export const opaque = (...parts) => createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 16);

export const BEFORE_CUT = 100_000;

/** Free text made safe to show, or null when there is none. */
export function clean(text, max = 300) {
  if (typeof text !== 'string') return null;
  // Cut before the search too: a text of many megabytes is not worth it.
  const out = redact(plain(text.slice(0, max + BEFORE_CUT))).trim();
  return !out ? null : out.length > max ? `${out.slice(0, max - 1)}…` : out;
}

/** Without the colours and links of a terminal. */
export const colourless = (text) => text.replace(/\u001b\[[0-9;:?]{0,40}[A-Za-z]|\u001b\][^\u0007\u001b\n]{0,2000}(?:\u0007|\u001b\\)/g, '');

/** Without control characters too. */
const plain = (text) => colourless(text).replace(/[\u0000-\u0008\u000b-\u001f\u007f‪-‮⁦-⁩]/g, '');

export const firstLine = (text, max) => clean(typeof text === 'string' ? text.trim().split('\n', 1)[0] : null, max);
