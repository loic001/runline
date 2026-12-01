/** Two pages of an activity, the older first. Not `whole`: entries may be missing between them. */
export function joinEntries(older, newer, { whole = true } = {}) {
  const ids = new Set(newer.map((e) => e.id));
  const meet = older.some((e) => ids.has(e.id));
  return whole || meet ? [...older.filter((e) => !ids.has(e.id)), ...newer] : newer;
}
