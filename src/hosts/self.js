// What this machine says of itself to a hub: its load and its sources as read, redacted. Printed by
// `runline --json --metrics` (a hub asks over ssh), and sent by `runline work machine` within its sync
// (docs/contract.md, "Machines"), which keeps its sources warm between two readings.

import { adapters } from '../adapters/index.js';
import { readSource } from '../adapter.js';
import { SCHEMA } from '../core/schema.js';
import { projectSources, readProjects } from '../projects/index.js';
import { safe } from '../server/safe.js';
import { measure } from './metrics.js';

/** The sources of a folder, as the page reads them: its projects when runline.projects.json is there. */
export async function sourcesOf({ root, home, plans = 'pstack' }) {
  const found = await readProjects({ root, home }).catch(() => null);
  return found ? projectSources(found, root, () => adapters({ plans })) : adapters({ plans });
}

/** `{ schema, kind: 'machine', now, metrics, snapshots }`, every value redacted. */
export async function readMachine(sources, ctx) {
  const [{ metrics }, snapshots] = await Promise.all([
    measure({ root: ctx.root, now: ctx.now }),
    Promise.all(sources.map((adapter) => readSource(adapter, ctx))),
  ]);
  return { schema: SCHEMA, kind: 'machine', now: ctx.now(), metrics: safe(metrics), snapshots: safe(snapshots) };
}
