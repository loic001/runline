// The snapshots of several machines, as one list for the core. Pure.
//
// - The machine where runline runs keeps its ids: links, logs and answers work as before.
// - Every other machine's ids get its name in front: claude:x on forge is forge--claude:x.
//   Two machines never give the same id.
// - Plans and tasks are the same work wherever they are read: they keep their ids and
//   join the source of the same adapter here, their place says the machine. A task
//   ticked on any machine counts once, as for worktrees.
// - Each source says which machine it came from. A machine that does not answer keeps
//   its last snapshots, its sources in error: nobody of it is said at work.

import { SCHEMA, isAdapterId } from '../core/schema.js';
import { SEPARATOR } from './config.js';

const OWN = ['runs', 'agents', 'attempts', 'needs', 'events'];
const SHARED = ['plans', 'tasks'];
const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** `local`: `{ name, snapshots }`; `remotes`: `[{ name, snapshots, reachable, error }]`. */
export function joinMachines({ local, remotes, now }) {
  if (!remotes.length) return local.snapshots;
  const out = local.snapshots.map((s) => mark(s, local.name));
  const home = new Map(out.filter((s) => isObject(s?.source)).map((s) => [s.source.id, s]));
  for (const remote of remotes) {
    for (const [i, raw] of remote.snapshots.entries()) {
      const { snapshot, shared, adapterId, label } = moved(raw, remote, i, now);
      out.push(snapshot);
      if (!shared.plans.length && !shared.tasks.length) continue;
      let into = home.get(adapterId);
      if (!into) {
        // Nothing of this adapter here: its plans get a source of their own name.
        into = { schema: SCHEMA, source: { id: adapterId, label, status: 'ok', readAt: snapshot.source.readAt ?? now, machine: remote.name }, plans: [], tasks: [] };
        out.push(into);
        home.set(adapterId, into);
      }
      for (const kind of SHARED) into[kind] = [...(Array.isArray(into[kind]) ? into[kind] : []), ...shared[kind]];
    }
  }
  return out;
}

export const placeOn = (machine, place) => (place ? `${machine}: ${place}` : machine);
export const prefixed = (machine, id) => `${machine}${SEPARATOR}${id}`;

/** A copy of a snapshot of here, with its machine and the places of its plans. */
function mark(snapshot, name) {
  if (!isObject(snapshot) || !isObject(snapshot.source)) return snapshot;
  const out = { ...snapshot, source: { ...snapshot.source, machine: name } };
  for (const kind of SHARED) if (Array.isArray(snapshot[kind])) out[kind] = snapshot[kind].map((e) => (isObject(e) ? { ...e, place: placeOn(name, e.place) } : e));
  return out;
}

function moved(raw, { name, reachable, error }, i, now) {
  const empty = { plans: [], tasks: [] };
  const adapterId = raw?.source?.id;
  const id = isAdapterId(adapterId) ? prefixed(name, adapterId) : null;
  if (!isObject(raw) || !isObject(raw.source) || !isAdapterId(id)) {
    const source = { id: prefixed(name, `unreadable-${i + 1}`), label: 'Unreadable', status: 'error', error: 'what it sent cannot be read', readAt: now, machine: name };
    return { snapshot: { schema: SCHEMA, source }, shared: empty, adapterId: null };
  }
  const ref = (v) => (typeof v === 'string' && v.includes(':') ? prefixed(name, v) : v);
  const snapshot = { ...raw, source: { ...raw.source, id, machine: name } };
  if (!reachable && raw.source.status !== 'absent') Object.assign(snapshot.source, { status: 'error', error: `${name} does not answer: ${error ?? 'cause unknown'}` });
  for (const kind of OWN) {
    if (!Array.isArray(raw[kind])) continue;
    snapshot[kind] = raw[kind].map((e) => {
      if (!isObject(e)) return e;
      const copy = { ...e, id: ref(e.id) };
      if ('agentId' in e) copy.agentId = ref(e.agentId);
      if ('runId' in e) copy.runId = ref(e.runId);
      return copy; // taskId stays: tasks are shared
    });
  }
  const shared = {};
  for (const kind of SHARED) {
    shared[kind] = Array.isArray(raw[kind]) ? raw[kind].map((e) => (isObject(e) ? { ...e, place: placeOn(name, e.place) } : e)) : [];
    snapshot[kind] = [];
  }
  return { snapshot, shared, adapterId, label: typeof raw.source.label === 'string' ? raw.source.label : adapterId };
}
