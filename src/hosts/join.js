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
// - A machine that reads its folder without runline.projects.json sends no project. When
//   the plans it holds are of one project here, and of no other, its folder is taken as
//   that project: its ids and entries become those it would send with the file.

import { machineLook } from '../core/machines.js';
import { SCHEMA, isAdapterId } from '../core/schema.js';
import { SEPARATOR } from './config.js';
import { intoProject } from '../projects/adapters.js';

const OWN = ['runs', 'agents', 'attempts', 'needs', 'events'];
const SHARED = ['plans', 'tasks'];
const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** `local`: `{ name, snapshots }`; `remotes`: `[{ name, snapshots, reachable, error }]`. */
export function joinMachines({ local, remotes, now }) {
  if (!remotes.length) return local.snapshots;
  const out = local.snapshots.map((s) => mark(s, local.name));
  const home = new Map(out.filter((s) => isObject(s?.source)).map((s) => [s.source.id, s]));
  const projectOf = plansOfProjects(local.snapshots);
  for (const remote of remotes) {
    for (const [i, raw] of adopted(remote.snapshots, projectOf).entries()) {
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

/**
 * The machines, those ssh does not reach (or has not yet) given the load their last sync
 * told the coordinator, as status.json says it (`sources[].work.machines`). A machine that
 * takes no inbound ssh, a laptop, still syncs out: it shows, `via: 'sync-load'`, its agents not.
 */
export function withSynced(machines, sources) {
  const synced = new Map(sources.flatMap((s) => (s.work?.answering ? s.work.machines : []))
    .filter((w) => w.answering && w.metrics).map((w) => [w.name, w]));
  return machines.map((m) => {
    const told = synced.get(m.name);
    if (m.local || !told || (m.reachable && m.metrics)) return m;
    return { ...m, ...machineLook({ reachable: true, metrics: told.metrics }), reachable: true, downSince: null, error: null, metrics: told.metrics, lastReadAt: told.lastSyncAt, skew: null, via: 'sync-load' };
  });
}

/** `<adapter>:<rest>` of a plan here -> its projects, from sources that carry one. */
function plansOfProjects(snapshots) {
  const of = new Map();
  for (const s of snapshots) {
    const project = s?.source?.project;
    if (typeof project !== 'string' || !Array.isArray(s.plans)) continue;
    const head = `${s.source.id}:`;
    const base = s.source.id.endsWith(`-${project}`) ? s.source.id.slice(0, -project.length - 1) : s.source.id;
    for (const p of s.plans) if (typeof p?.id === 'string' && p.id.startsWith(head)) {
      const key = `${base}:${p.id.slice(head.length)}`;
      of.set(key, new Set([...(of.get(key) ?? []), project]));
    }
  }
  return of;
}

/**
 * The snapshots of a machine that tells no project, in the one project here whose plans
 * it holds. As it is when it tells one, when nothing matches, or when two projects do.
 */
function adopted(snapshots, projectOf) {
  const valid = snapshots.filter((s) => isObject(s) && isObject(s.source));
  if (!projectOf.size || valid.some((s) => s.source.project !== undefined)) return snapshots;
  const found = new Set(valid.flatMap((s) => (Array.isArray(s.plans) ? s.plans : []).flatMap((p) => [...(projectOf.get(p?.id) ?? [])])));
  if (found.size !== 1) return snapshots;
  const [project] = found;
  // The needs of the folder runline runs in keep their id, as runline does with the file.
  const bases = valid.map((s) => s.source.id).filter((id) => isAdapterId(id) && id !== 'needs');
  const known = new RegExp(`^(${bases.join('|')}):`); // adapter ids are letters, digits and dashes
  const rename = (v) => (bases.length ? v.replace(known, `$1-${project}:`) : v);
  return snapshots.map((s) => {
    if (!isObject(s) || !isObject(s.source) || !isAdapterId(s.source.id)) return s;
    const moved = intoProject(s, project, rename);
    const id = s.source.id === 'needs' ? s.source.id : `${s.source.id}-${project}`;
    return isAdapterId(id) ? { ...moved, source: { ...moved.source, id } } : s;
  });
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
