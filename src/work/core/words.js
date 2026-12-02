// Words for the person: the nearest known word to one that is not known.

/** How many letters to add, remove or change to go from one word to the other. */
export function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** The known word a person most likely meant, or null when none is close. Case alone is always close. */
export function nearest(word, known) {
  const low = String(word).toLowerCase();
  let best = null;
  let least = Infinity;
  for (const candidate of known) {
    const d = distance(low, candidate.toLowerCase());
    if (d < least) [best, least] = [candidate, d];
  }
  // one letter for a short word, two from four letters on, a third of a long one
  const far = best === null ? 0 : Math.min(low.length, best.length) < 4 ? 1 : Math.max(2, Math.floor(best.length / 3));
  return best !== null && least <= far ? best : null;
}
