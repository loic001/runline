// The work of a fleet, as `runline work coordinator` writes it for the page: <root>/.runline/status.json
// (docs/contract.md, "status.json"). Only reads. The page shows what it says and never acts on it.

import { hostname as osHostname } from 'node:os';
import { join } from 'node:path';
import { readMetrics } from '../core/machines.js';
import { FLEET_FILE, nameOf, readFleet } from '../hosts/config.js';
import { STATUS_SCHEMA, STATUS_STALE_MS, parseAttemptId } from '../work/core/index.js';
import { fileInfo, readText } from './lib/files.js';
import { snapshot } from './lib/snapshot.js';
import { clean } from './lib/text.js';

export const WORK_STATUS_FILE = '.runline/status.json';
/** Items the page is told of, in the queue's order. */
const MOST_ITEMS = 400;

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v : []);
const words = (v, max = 200) => clean(v, max);
const copy = (v) => (isObject(v) ? v : {});

/** The status as the file holds it. Throws words, never a path. */
function readStatus(text) {
  let status;
  try {
    status = JSON.parse(text);
  } catch {
    throw new Error('status.json is not valid JSON');
  }
  if (!isObject(status) || status.kind !== 'work-status' || !Number.isFinite(status.at)) throw new Error('status.json is not a status of the work');
  if (status.schema !== STATUS_SCHEMA) throw new Error(`status.json has schema ${JSON.stringify(status.schema)}, this reads ${STATUS_SCHEMA}`);
  return status;
}

/** `atlas/billing/1.1` -> `atlas.billing.1.1`: a name, with no slash. */
const slug = (item) => item.replaceAll('/', '.');

/** What proved an item or a merge (runline-runners 5.3): each command, its exit code, its time and its lines, cleaned. */
const evidenceOf = (v) => list(v).slice(0, 40).map((raw) => {
  const e = copy(raw);
  return { command: words(e.command, 1024), code: Number.isInteger(e.code) ? e.code : null, ms: Number.isFinite(e.ms) ? e.ms : null, tail: words(e.tail, 2048) };
}).filter((e) => e.command);

/** The names the page reads, from what the coordinator wrote. The schema keeps the fields it knows and counts the rest. */
function workOf(status) {
  const machines = list(status.machines).map((raw) => {
    const m = copy(raw);
    return {
      name: words(m.name, 64), account: words(m.account, 64), slots: m.slots, running: m.running, free: m.free, answering: m.answering,
      lastSyncAt: Number.isFinite(m.lastSyncAt) ? m.lastSyncAt : null, metrics: readMetrics(m.metrics),
      away: words(m.away), drained: isObject(m.drained) ? { by: words(m.drained.by, 64), why: words(m.drained.why) } : null, pace: m.pace,
      items: list(m.items).map((i) => words(i, 200)),
      leases: list(m.leases).map((l) => ({ attempt: words(copy(l).attempt, 200), item: words(copy(l).item, 200), expiresAt: copy(l).expiresAt })),
    };
  });
  const items = list(status.items).slice(0, MOST_ITEMS).map((raw) => {
    const i = copy(raw);
    return { id: words(i.id, 200), title: words(i.title) ?? words(i.id, 200), state: words(i.state, 64), cause: words(i.cause, 64), machine: words(i.machine, 64), attempt: words(i.attempt, 200), failures: i.failures, evidence: evidenceOf(i.evidence) };
  });
  const merged = list(status.merged).map((raw) => ({ item: words(copy(raw).item, 200), at: copy(raw).at, live: words(copy(raw).live, 64), evidence: evidenceOf(copy(raw).evidence) }));
  return { machines, items, merged };
}

/** One agent for each item that has a live attempt, one attempt for each lease: where the page already shows agents. */
function agentsOf(status, work, { id, link }) {
  const syncs = new Map(list(status.machines).map((m) => [copy(m).name, copy(m).lastSyncAt]));
  const titles = new Map(work.items.filter((i) => i.id).map((i) => [i.id, i.title]));
  const agents = new Map();
  const attempts = [];
  for (const machine of work.machines) {
    for (const lease of machine.leases) {
      const parsed = parseAttemptId(lease.attempt);
      if (!parsed || parsed.item !== lease.item) continue;
      const [, change, task] = parsed.item.split('/');
      const agentId = `${id}:${slug(parsed.item)}`;
      const sign = syncs.get(machine.name);
      agents.set(agentId, {
        id: agentId, label: `${task} ${titles.get(parsed.item) ?? parsed.item}`, taskId: link(change, task), lane: change, machine: machine.name,
      });
      attempts.push({
        id: `${agentId}.a${parsed.n}`, agentId, ...(Number.isFinite(sign) && { lastSignAt: sign }),
        doing: `Item ${parsed.item}, attempt ${parsed.n} on ${machine.name}`,
      });
    }
  }
  return { agents: [...agents.values()], attempts };
}

/** A coordinator that does not answer: what an old file said is not told as if it were true now. */
const silent = (self, ctx, work) => snapshot(self, ctx, 0, { work: { ...work, machines: [], items: [], merged: [] }, agents: [], attempts: [] });

/**
 * The snapshot of a status read from the file (or invented, as the demo does), by the clock of `ctx`.
 * `self`: `{ id, label }` of the source. `link(change, task)`: the id of the task an agent works on.
 */
export function workSnapshot(status, ctx, self = { id: 'work', label: 'Work' }, link = (change, task) => `openspec:${change}:${task}`) {
  const answering = Math.abs(ctx.now() - status.at) <= STATUS_STALE_MS;
  const coordinator = words(copy(status.coordinator).machine, 64);
  if (!answering) return silent(self, ctx, { answering, at: status.at, coordinator });
  const work = workOf(status);
  return snapshot(self, ctx, 0, { work: { answering, at: status.at, coordinator, ...work }, ...agentsOf(status, work, { id: self.id, link }) });
}

/**
 * `hostname`: this machine's name, to know whether fleet.yaml makes it the coordinator. A status
 * that is missing there is a coordinator that does not answer: nobody wrote it yet, or it stopped.
 */
export function workAdapter({ hostname = osHostname } = {}) {
  const self = { id: 'work', label: 'Work' };
  const statusPath = ({ root }) => join(root, WORK_STATUS_FILE);

  /** The coordinator of this folder's fleet.yaml, when it is this machine; else null. */
  async function mine(ctx) {
    const text = await readText(join(ctx.root, FLEET_FILE)).catch(() => null);
    const coordinator = text === null ? null : readFleet(text).fleet?.coordinator ?? null;
    return coordinator !== null && coordinator === nameOf(hostname()) ? coordinator : null;
  }

  return {
    ...self,
    detect: async (ctx) => Boolean(await fileInfo(statusPath(ctx))) || (await mine(ctx)) !== null,
    read: async (ctx) => {
      const text = await readText(statusPath(ctx));
      if (text === null) {
        const coordinator = await mine(ctx);
        if (coordinator === null) throw new Error('status.json is not there');
        return silent(self, ctx, { answering: false, at: null, coordinator });
      }
      return workSnapshot(readStatus(text), ctx, self);
    },
  };
}
