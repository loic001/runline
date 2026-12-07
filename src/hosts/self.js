// What this machine says of itself to a hub: its load and its sources as read, redacted. Printed by
// `runline --json --metrics` (a hub asks over ssh), and sent by `runline work machine` within its sync
// (docs/contract.md, "Machines"), which keeps its sources warm between two readings.

import { adapters } from '../adapters/index.js';
import { readSource } from '../adapter.js';
import { SCHEMA } from '../core/schema.js';
import { projectSources, readProjects } from '../projects/index.js';
import { safe } from '../server/safe.js';
import { gunzipSync, gzipSync } from 'node:zlib';
import { measure } from './metrics.js';
import { capped } from './ssh.js';

const SHARED = ['plans', 'tasks'];

/**
 * A reading for the sync line: `{ gz }`, the JSON gzipped in base64, at most `most` long. Capped as the page
 * caps it; when still too long, without plans and tasks, which the coordinator's folder reads itself:
 * what only this machine knows is its agents. Null when even that is too long.
 */
export function packReading(reading, most) {
  const pack = (value) => gzipSync(JSON.stringify(value)).toString('base64');
  const whole = { ...reading, snapshots: capped(reading.snapshots) };
  const full = pack(whole);
  if (full.length <= most) return { gz: full };
  const lean = pack({ ...whole, snapshots: whole.snapshots.map((s) => Object.fromEntries(Object.entries(s).filter(([kind]) => !SHARED.includes(kind)))) });
  return lean.length <= most ? { gz: lean } : null;
}

/** The JSON text of a packed reading, refused above `most` bytes once unpacked. Throws on anything else. */
export function unpackReading(packed, most = 64 * 1024 * 1024) {
  return gunzipSync(Buffer.from(packed.gz, 'base64'), { maxOutputLength: most }).toString('utf8');
}

/** The sources of a folder, as the page reads them: its projects when runline.projects.json is there. */
export async function sourcesOf({ root, home, plans = 'pstack' }) {
  const found = await readProjects({ root, home }).catch(() => null);
  return found ? projectSources(found, root, () => adapters({ plans })) : adapters({ plans });
}

/**
 * `{ schema, kind: 'machine', now, metrics, snapshots }`, every value redacted. `good`: the last good
 * snapshot of each source, by id, kept by a reader that reads again and again: a source that fails keeps
 * its last data, in error, as the page keeps it.
 */
export async function readMachine(sources, ctx, good = new Map()) {
  const [{ metrics }, snapshots] = await Promise.all([
    measure({ root: ctx.root, now: ctx.now }),
    Promise.all(sources.map(async (adapter) => {
      const snapshot = await readSource(adapter, ctx, { previous: good.get(adapter.id) ?? null });
      if (snapshot.source.status === 'ok') good.set(adapter.id, snapshot);
      return snapshot;
    })),
  ]);
  return { schema: SCHEMA, kind: 'machine', now: ctx.now(), metrics: safe(metrics), snapshots: safe(snapshots) };
}
