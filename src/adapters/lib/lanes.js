// What the lane files of a parallel run say of their tasks: `loop/lanes/<lane>.md`,
// written by the agents of the lane. Free text; two forms are read, the rest is left:
//   a status line that says when a task started, with its time of day:
//     - 2.3 started 2026-12-02T10:04:00Z
//     - storefront-scanning 1.4: started at 2026-12-02 10:04
//   a task under a heading `Blocked`, or a line that says it is blocked:
//     ## Blocked
//     - 1.1 needs a person to sign the labels.
//     - 2.2: blocked, no key for the sandbox

const ID = String.raw`(\d+(?:\.\d+){1,5})`;
const TIME = /(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d{2}:?\d{2})?/;
const STARTED = /\b(?:started|starts|start|began|begun)\b/i;
const ITEM = new RegExp(String.raw`^\s*[-*+]\s+(?:Task\s+)?(?:([A-Za-z][\w-]*)\s+)?${ID}\b[\s:,.)—-]*(.*)$`);
const SAYS_BLOCKED = new RegExp(String.raw`^\s*(?:[-*+]\s+)?(?:Task\s+)?(?:([A-Za-z][\w-]*)\s+)?${ID}\b[\s:,—-]*(?:is\s+)?blocked\b[\s:,.—-]*(.*)$`, 'i');

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const WORD = /^[\w-]+$/;

/**
 * How often each known name stands alone in the text, the names never said left out.
 * A name of letters, digits, `_` and `-` alone is a whole word: one pass over the words
 * counts them all, where a search per name would read the text once per change.
 */
function namesIn(text, known) {
  const counts = new Map();
  for (const [word] of text.matchAll(/[\w-]+/g)) if (known.has(word) && WORD.test(word)) counts.set(word, (counts.get(word) ?? 0) + 1);
  for (const name of known) {
    if (WORD.test(name)) continue;
    const n = text.match(new RegExp(`(^|[^\\w-])${escape(name)}(?![\\w-])`, 'g'))?.length ?? 0;
    if (n) counts.set(name, n);
  }
  return counts;
}

/**
 * `{ starts: [{ change, id, at }], blocked: [{ change, id, text }] }`. `changes`: the names
 * of the changes known, to tell which one a line speaks of; null when it cannot be told.
 */
export function parseLane(text, changes) {
  const known = new Set(changes);
  // The change of the lane: the one it names most, when no other is named as often.
  const counts = [...namesIn(text, known)].sort((a, b) => b[1] - a[1]);
  const own = counts.length && (counts.length === 1 || counts[0][1] > counts[1][1]) ? counts[0][0] : null;
  const which = (word) => (word && known.has(word) ? word : own);
  const starts = [];
  const blocked = [];
  let underBlocked = false;
  for (const line of text.split(/\r?\n/)) {
    const heading = line.match(/^#{1,6}\s+(.*)$/);
    if (heading) {
      underBlocked = /^blocked\b/i.test(heading[1].trim());
      continue;
    }
    const time = line.match(TIME);
    const item = line.match(ITEM);
    if (time && STARTED.test(line) && item) {
      const at = Date.parse(`${time[1]}T${time[2]}${time[3] ?? ''}`);
      if (Number.isFinite(at)) starts.push({ change: which(item[1]), id: item[2], at });
      continue;
    }
    const says = line.match(SAYS_BLOCKED);
    if (says) blocked.push({ change: which(says[1]), id: says[2], text: says[3].trim() || 'blocked' });
    else if (underBlocked && item) blocked.push({ change: which(item[1]), id: item[2], text: item[3].trim() || 'blocked' });
  }
  return { starts, blocked };
}
