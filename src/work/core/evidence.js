// What was run to prove a task (runline-runners, part Q): one Evidence record per test and check
// command the runner or the merger ran, the `Tested:` trailers of a merge commit, and the proof of
// a research attempt. Pure.

/** @typedef {import('./types.js').Evidence} Evidence */

/** The lines of a command's output an Evidence record keeps, and its most characters. */
export const TAIL_LINES = 20;
export const TAIL_BYTES = 2048;

/** Where a research task writes its answer. */
export const researchPath = (change, task) => `openspec/changes/${change}/research/${task}.md`;

/**
 * One record of a command that ran: its last TAIL_LINES lines, redacted by the caller, cut to
 * TAIL_BYTES. 5.1.
 * @param {{ command: string, code: number, ms: number, head: string, tree: string | null, output: string }} ran
 * @returns {Evidence}
 */
export function evidenceOf({ command, code, ms, head, tree, output }) {
  const lines = output.replace(/\n$/, '').split('\n').slice(-TAIL_LINES).join('\n');
  return { command, code, ms, head, tree, tail: lastBytes(lines, TAIL_BYTES) };
}

/** The end of a text, `most` bytes of UTF-8 at most, cut between characters. */
function lastBytes(text, most) {
  const encoder = new TextEncoder();
  if (encoder.encode(text).length <= most) return text;
  const chars = [...text];
  let bytes = 0;
  let from = chars.length;
  while (from > 0 && bytes + encoder.encode(chars[from - 1]).length <= most) bytes += encoder.encode(chars[(from -= 1)]).length;
  return chars.slice(from).join('');
}

/**
 * The trailers of a merge commit, one per record, as `Tested: npm test -w db, exit 0, 41s`. 5.2.
 * @param {Evidence[]} records
 * @returns {string[]}
 */
export function trailersOf(records) {
  return records.map(({ command, code, ms }) => `${TESTED}${command.replace(/\s+/g, ' ')}, exit ${code}, ${duration(ms)}`);
}

const TESTED = 'Tested: ';
const TRAILER = /^Tested: (.+), exit (-?\d+), (?:(\d+)h)?(?:(\d+)m)?(\d+)s$/;

/** A duration in a trailer: `41s`, `3m12s`, `1h02m03s`, to the second. */
function duration(ms) {
  const all = Math.round(ms / 1000);
  const [h, m, s] = [Math.floor(all / 3600), Math.floor((all % 3600) / 60), all % 60];
  const two = (n) => String(n).padStart(2, '0');
  if (h) return `${h}h${two(m)}m${two(s)}s`;
  return m ? `${m}m${two(s)}s` : `${s}s`;
}

/**
 * The records a merge commit's message carries back, without their lines (`tail: ''`, `head` the
 * merge commit, `tree` null). 5.2.
 * @param {string} message
 * @param {string} commit
 * @returns {Evidence[]}
 */
export function readTrailers(message, commit) {
  return message.split('\n').flatMap((line) => {
    const got = TRAILER.exec(line.trimEnd());
    if (!got) return [];
    const [, command, code, h = 0, m = 0, s] = got;
    return [{ command, code: Number(code), ms: ((Number(h) * 60 + Number(m)) * 60 + Number(s)) * 1000, head: commit, tree: null, tail: '' }];
  });
}

/**
 * The verdict on a research attempt from what its branch changed: done only when its document is
 * new and not empty, its task is ticked (its task list changed by that tick only), and no other
 * file changed; else `research-scope` with the other files, `not-ticked`, or `research-empty` for a
 * document that is missing, empty, or was there before. 4.2.
 * @param {{ path: string, changed: string[], added: boolean, empty: boolean, ticked: boolean, tasksFile: string }} facts
 * @returns {import('./types.js').FailReason | null}
 */
export function researchProof({ path, changed, added, empty, ticked, tasksFile }) {
  const others = changed.filter((file) => file !== path && file !== tasksFile);
  if (others.length) return { kind: 'research-scope', files: others };
  if (!ticked) return { kind: 'not-ticked' };
  if (!added || empty) return { kind: 'research-empty', path };
  return null;
}
