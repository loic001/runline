// What changed between two states, and back. Entries are whole: simple and safe.

import { SCHEMA, KINDS } from './schema.js';
import { byTime } from './order.js';

// `machines` is added by the server when it reads machines; older states may lack it.
const LISTS = ['sources', ...KINDS, 'interruptions', 'machines'];

function sameSchema(...messages) {
  for (const m of messages) if (m.schema !== SCHEMA) throw new Error(`schema ${JSON.stringify(m.schema)} is not ${SCHEMA}`);
}

/** null when nothing but the clock moved. */
export function diff(older, newer) {
  sameSchema(older, newer);
  const change = { schema: SCHEMA, now: newer.now, set: {}, gone: {} };
  for (const list of LISTS) {
    const before = new Map((older[list] ?? []).map((e) => [e.id, JSON.stringify(e)]));
    const set = (newer[list] ?? []).filter((e) => before.get(e.id) !== JSON.stringify(e));
    const ids = new Set((newer[list] ?? []).map((e) => e.id));
    const gone = [...before.keys()].filter((id) => !ids.has(id));
    if (set.length) change.set[list] = set;
    if (gone.length) change.gone[list] = gone;
  }
  return Object.keys(change.set).length + Object.keys(change.gone).length ? change : null;
}

export function patch(state, change) {
  sameSchema(state, change);
  const next = { ...state, now: change.now };
  for (const list of LISTS) {
    const replaced = new Set([...(change.set[list] ?? []).map((e) => e.id), ...(change.gone[list] ?? [])]);
    if (replaced.size) next[list] = [...(state[list] ?? []).filter((e) => !replaced.has(e.id)), ...(change.set[list] ?? [])].sort(byTime);
  }
  return next;
}
