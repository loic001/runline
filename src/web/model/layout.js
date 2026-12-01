// From times to pixels. A view is what the person chose: { span, end }, where
// `span: null` is everything and `end: null` follows now.

const MIN = 60_000, HOUR = 60 * MIN;
const LEAST = MIN, MOST = 40 * 24 * HOUR;
const AFTER = 0.04; // room kept after now
const NARROW = 3; // the least width of a bar
const PAD = 14; // around the words of a bar
const GAP = 4;

export const PRESETS = [['30m', 30 * MIN], ['2h', 2 * HOUR], ['all', null]];
export const presetOf = (view) => (view.end === null ? PRESETS.find(([, span]) => span === view.span)?.[0] ?? null : null);

export function defaultView({ now, first, last }) {
  const all = first === null || now - first <= 4.5 * HOUR || now - last > 2 * HOUR;
  return { span: all ? null : 2 * HOUR, end: null };
}

export function windowOf({ span, end }, { now, first }) {
  if (end !== null) return { from: end - span, to: end, follows: false };
  const back = span ?? (first === null ? HOUR : Math.max(LEAST, (now - first) * 1.03));
  return { from: now - back, to: now + back * AFTER, follows: true };
}

/** The view of a window. One that reaches now follows it. */
function viewOf(from, to, now) {
  if (to >= now) return { span: limit(now - from), end: null };
  return { span: limit(to - from), end: to };
}
const limit = (span) => Math.min(MOST, Math.max(LEAST, span));

export function zoom(view, factor, at, clock) {
  const { from, to } = windowOf(view, clock);
  const size = limit((to - from) * factor);
  const start = at - ((at - from) / (to - from)) * size;
  return viewOf(start, start + size, clock.now);
}

export function pan(view, by, clock) {
  const { from, to, follows } = windowOf(view, clock);
  if (follows && by >= 0) return view;
  const size = follows ? clock.now - from : to - from;
  const end = (follows ? clock.now : to) + by;
  return end >= clock.now ? { span: limit(size), end: null } : { span: limit(size), end };
}

export const zoomTo = (a, b, { now }) => viewOf(Math.min(a, b), Math.max(a, b), now);

/**
 * Bars of one lane on rows, without overlap of bars or words. Rows are given over
 * all times, so that moving in time keeps every bar on its row.
 */
export function place(bars, { from, to }, width, measure) {
  const scale = width / (to - from);
  const px = (t) => (t - from) * scale;
  const ends = [];
  const rowOf = new Map();
  const placed = [];
  for (const bar of bars.toSorted((a, b) => a.from - b.from)) {
    const x0 = px(bar.from);
    const x1 = Math.max(px(bar.tail ?? bar.to), x0 + NARROW);
    const { side, text, most } = label(bar, { x0, x1, end: px(bar.to) }, width, measure);
    const left = side === 'before' ? x0 - most : x0;
    const right = side === 'after' ? x1 + most : x1;
    let row = ends.findIndex((end) => end + GAP <= left);
    if (row < 0) row = ends.length;
    ends[row] = right;
    rowOf.set(bar.id, row);
    if (x1 < 0 || x0 > width) continue;
    const x = Math.max(0, x0);
    const solid = Math.max(NARROW, Math.min(width, px(bar.to)) - x);
    placed.push({ ...bar, row, side, x, w: solid, tailW: bar.tail === null ? 0 : Math.max(0, Math.min(width, x1) - x - solid), left, right, text, most });
  }
  // Rows with nothing to see take no place.
  const used = [...new Set(placed.map((p) => p.row))].sort((a, b) => a - b);
  for (const p of placed) p.row = used.indexOf(p.row);
  return { placed, rows: used.length, rowOf };
}

/** The words of a bar, their side and the most they may take. The name goes last: first the note, then its end. */
function label(bar, { x0, x1, end }, width, measure) {
  const name = bar.label.length > 42 ? `${bar.label.slice(0, 41)}…` : bar.label;
  const full = bar.note ? `${name}, ${bar.note}` : name;
  const wide = measure(full) + PAD;
  if (bar.look !== 'cut' && wide <= end - x0) return { side: 'in', text: full, most: wide };
  // At the right edge of a bar that goes on after it, no place is better.
  if (x1 + wide <= width || x1 > width + NARROW) return { side: 'after', text: full, most: wide };
  if (x0 >= wide) return { side: 'before', text: full, most: wide };
  const side = x0 > width - x1 ? 'before' : 'after';
  const room = Math.max(0, side === 'before' ? x0 : width - x1);
  return { side, text: name, most: Math.min(measure(name) + PAD, room) };
}

/** Marks of the same kind closer than 12 pixels are one. */
export function cluster(marks, { from, to }, width) {
  const scale = width / (to - from);
  const groups = [];
  for (const mark of marks.toSorted((a, b) => a.at - b.at)) {
    const x = (mark.at - from) * scale;
    if (x < 0 || x > width) continue;
    const last = groups.findLast((g) => g.kind === mark.kind);
    if (last && x - last.x < 12) last.marks.push(mark);
    else groups.push({ id: mark.id, kind: mark.kind, x, marks: [mark] });
  }
  return groups;
}
