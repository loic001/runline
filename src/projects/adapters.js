// The adapters of several projects. Each project reads each of its folders with its
// own set of adapters; what one kind of adapter gives in all the folders of a project
// is one source, `<adapter>-<project>`, whose ids say the project and whose entries carry it.

import { readSource } from '../adapter.js';
import { KINDS, SCHEMA } from '../core/schema.js';

const LINKS = ['id', 'agentId', 'runId', 'planId', 'taskId'];
const ONCE = new Set(['runs', 'agents', 'attempts', 'needs', 'events']); // told by several folders, kept once
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Entries with the ids of the project and the project written in each. */
export function intoProject(snapshot, project, rename) {
  const out = { schema: snapshot.schema, source: { ...snapshot.source, project } };
  if (snapshot.work !== undefined) out.work = snapshot.work; // the work of a fleet belongs to no folder
  for (const kind of KINDS) {
    if (!Array.isArray(snapshot[kind])) continue;
    out[kind] = snapshot[kind].map((entry) => {
      if (typeof entry !== 'object' || entry === null) return entry;
      const moved = { ...entry, project };
      for (const key of LINKS) if (typeof moved[key] === 'string') moved[key] = rename(moved[key]);
      return moved;
    });
  }
  return out;
}

/** One kind of adapter over every folder of a project. `parts`: `[{ folder, adapter }]`. */
function combined(project, parts, bases, { timeoutMs } = {}) {
  const base = parts[0].adapter;
  const id = `${base.id}-${project.id}`;
  const label = `${base.label}, ${project.label}`;
  const known = new RegExp(`^(${bases.map(escape).join('|')}):`);
  const rename = (v) => v.replace(known, `$1-${project.id}:`);
  const back = (v) => (v.startsWith(`${id}:`) ? `${base.id}:${v.slice(id.length + 1)}` : v);
  const at = (ctx, folder) => ({ ...ctx, root: folder });
  const good = new Map(); // folder -> its last good snapshot

  async function detect(ctx) {
    for (const { folder, adapter } of parts) {
      try {
        if (await adapter.detect(at(ctx, folder))) return true;
      } catch {
        ctx.signal?.throwIfAborted();
      }
    }
    return false;
  }

  async function read(ctx) {
    const snapshots = await Promise.all(parts.map(async ({ folder, adapter }) => {
      const snapshot = await readSource(adapter, at(ctx, folder), { previous: good.get(folder) ?? null, timeoutMs });
      if (snapshot.source.status === 'ok') good.set(folder, snapshot);
      return snapshot;
    }));
    const ok = snapshots.filter((s) => s.source.status === 'ok');
    const bad = snapshots.filter((s) => s.source.status === 'error');
    const source = { id, label, readAt: ctx.now(), project: project.id, skipped: 0 };
    if (!ok.length && !bad.length) return { schema: SCHEMA, source: { ...source, status: 'absent' } };
    const lists = Object.fromEntries(KINDS.map((kind) => [kind, []]));
    const seen = new Set();
    for (const snapshot of snapshots) {
      source.skipped += snapshot.source.skipped ?? 0;
      const moved = intoProject(snapshot, project.id, rename);
      for (const kind of KINDS) {
        for (const entry of moved[kind] ?? []) {
          const key = `${kind} ${entry?.id}`;
          if (ONCE.has(kind) && seen.has(key)) continue;
          seen.add(key);
          lists[kind].push(entry);
        }
      }
    }
    // The folders may each hold a status of the work: the newest is the one the coordinator wrote last.
    const work = ok.filter((s) => s.work).map((s) => s.work).toSorted((a, b) => (b.at ?? -1) - (a.at ?? -1))[0];
    const told = work ? { work } : {};
    // A folder that cannot be read is told; the others still are.
    if (!ok.length) return { schema: SCHEMA, source: { ...source, status: 'error', error: bad[0].source.error }, ...lists };
    // Read, but not all of it: said in `error`, so that no count passes for whole.
    const error = bad.length && `${bad.length} of ${snapshots.length} folders not read: ${bad[0].source.error}`;
    return { schema: SCHEMA, source: { ...source, status: 'ok', ...(error && { error }) }, ...told, ...lists };
  }

  /** The first folder that knows the attempt answers. */
  const ask = (method) => (parts.some((p) => p.adapter[method]) ? async (ctx, attemptId, ...more) => {
    for (const { folder, adapter } of parts) {
      if (!adapter[method]) continue;
      const answer = await adapter[method](at(ctx, folder), back(attemptId), ...more);
      if (answer !== null && answer !== undefined) return answer;
    }
    return null;
  } : undefined);

  const out = { id, label, detect, read };
  for (const method of ['activity', 'entry']) {
    const fn = ask(method);
    if (fn) out[method] = fn;
  }
  return out;
}

/**
 * The adapters of every project. `make()` gives a new set of adapters (they keep what
 * they read: one set per folder). `skip(folder, adapter)`: leave one out, as the needs
 * of the folder runline runs in, which the page answers.
 */
export function projectAdapters(projects, make, { skip = () => false, timeoutMs } = {}) {
  return projects.flatMap((project) => {
    const sets = project.folders.map((folder) => ({ folder, list: make() }));
    const bases = sets[0]?.list.map((a) => a.id) ?? [];
    return bases.flatMap((baseId, k) => {
      const parts = sets.map(({ folder, list }) => ({ folder, adapter: list[k] })).filter(({ folder, adapter }) => !skip(folder, adapter));
      return parts.length ? [combined(project, parts, bases, { timeoutMs })] : [];
    });
  });
}

/** The same adapter, its entries carrying a project. Ids are not changed. */
export function withProject(adapter, project) {
  if (!project) return adapter;
  return {
    ...adapter,
    read: async (ctx) => {
      const snapshot = await adapter.read(ctx);
      return intoProject(snapshot, project, (v) => v);
    },
  };
}
