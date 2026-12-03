// A merge conflict that is only ticks in a tasks.md (part D, the merger). Parallel groups of one
// change tick lines of the same file; two ticks on adjacent lines conflict in git although
// nothing contradicts. Pure: the text of the file with its conflicts, written in the diff3 style
// (ours, base, theirs), in; the union of the ticks out, or null for any other conflict.

const OURS = /^<{7}(?: |$)/;
const BASE = /^\|{7}(?: |$)/;
const SPLIT = /^={7}$/;
const THEIRS = /^>{7}(?: |$)/;
const OPEN = /^(\s*- )\[ \]( .*)$/;

/** The line as ticked, when it is an open task line; null otherwise. */
const tickedOf = (line) => {
  const open = OPEN.exec(line);
  return open ? `${open[1]}[x]${open[2]}` : null;
};

/**
 * The file with each conflict replaced by the union of the ticks of both sides, when every
 * conflicting hunk is only that: both sides have the base's lines, each either as in the base
 * or with its open task ticked. Null when the text holds no conflict, a conflict without its
 * base, or any other change in a conflicting hunk.
 * @param {string} text
 * @returns {string | null}
 */
export function unionOfTicks(text) {
  const lines = text.split('\n');
  const out = [];
  let hunks = 0;
  for (let i = 0; i < lines.length; i += 1) {
    if (!OURS.test(lines[i])) {
      out.push(lines[i]);
      continue;
    }
    const base = lines.findIndex((line, at) => at > i && BASE.test(line));
    const split = lines.findIndex((line, at) => at > base && SPLIT.test(line));
    const end = lines.findIndex((line, at) => at > split && THEIRS.test(line));
    if (base < 0 || split < 0 || end < 0 || lines.slice(i + 1, base).some((line) => SPLIT.test(line))) return null;
    const resolved = union(lines.slice(i + 1, base), lines.slice(base + 1, split), lines.slice(split + 1, end));
    if (!resolved) return null;
    out.push(...resolved);
    hunks += 1;
    i = end;
  }
  return hunks ? out.join('\n') : null;
}

function union(ours, base, theirs) {
  if (ours.length !== base.length || theirs.length !== base.length) return null;
  const out = [];
  for (const [i, line] of base.entries()) {
    const ticked = tickedOf(line);
    const sides = [ours[i], theirs[i]];
    if (sides.some((side) => side !== line && side !== ticked)) return null;
    out.push(sides.includes(ticked) ? ticked : line);
  }
  return out;
}
