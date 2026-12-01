// One order for every list, shared by merge and patch: time, then natural id.
const natural = new Intl.Collator('en', { numeric: true });
const when = (e) => e.startedAt ?? e.at ?? e.since ?? Infinity;

export function byTime(a, b) {
  const [x, y] = [when(a), when(b)];
  return x === y ? natural.compare(a.id, b.id) || (a.id < b.id ? -1 : 1) : x - y;
}
