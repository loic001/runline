// snapshots -> state. Pure: same snapshots and same `now`, same state.

import { SCHEMA, KINDS, isAdapterId, readSnapshot } from './schema.js';
import { attemptState, agentState } from './state.js';
import { byTime } from './order.js';
import { withPhases } from './phases.js';
import { interruptions } from './interruptions.js';

/** `options`: `now` in milliseconds, and any of LIMITS in state.js. */
export function merge(snapshots, options) {
  const reads = latestOfEach(snapshots.map((raw, i) => read(raw, i, options.now)));
  for (const r of reads) dropOrphans(r);
  const all = Object.fromEntries(KINDS.map((kind) => [kind, reads.flatMap((r) => r[kind])]));
  const has = Object.fromEntries(KINDS.map((kind) => [kind, new Set(all[kind].map((e) => e.id))]));
  const refusedOf = new Map(reads.map((r) => [r.source.id, Object.fromEntries(Object.entries(r.refused).map(([kind, ids]) => [kind, counts(ids)]))]));
  const refused = (kind, id) => refusedOf.get(sourceOfId(id))[kind].get(id) ?? 0;
  const link = (kind, id) => (has[kind].has(id) ? id : null);
  const sourceOk = new Map(reads.map((r) => [r.source.id, r.source.status === 'ok']));

  // Grouped once: a scan per agent, run or plan grows as the square of what 32 machines send.
  const attemptsOf = Map.groupBy(all.attempts, (t) => t.agentId);
  const tasksOf = Map.groupBy(all.tasks, (t) => t.planId);
  const attempts = [];
  const agents = all.agents.map((agent) => {
    const own = [...(attemptsOf.get(agent.id) ?? [])].sort(byTime);
    const context = { ...options, sourceOk: sourceOk.get(sourceOfId(agent.id)) };
    const told = own.map((t, i) => ({
      ...t, number: i + 1, ...attemptState(t, { ...context, nextStartedAt: own[i + 1]?.startedAt ?? null }),
    }));
    attempts.push(...told);
    return {
      ...agent, runId: link('runs', agent.runId), taskId: link('tasks', agent.taskId),
      startedAt: own[0]?.startedAt ?? null,
      state: agentState([...(refused('agents', agent.id) ? ['unknown'] : []), ...told.map((t) => t.state)]),
    };
  });
  const agentsOf = Map.groupBy(agents, (a) => a.runId);
  const runs = all.runs.map((run) => {
    const own = agentsOf.get(run.id) ?? [];
    const starts = own.map((a) => a.startedAt).filter((t) => t !== null);
    return withPhases({ ...run, startedAt: run.startedAt ?? (starts.length ? Math.min(...starts) : null) }, own, refused('runs', run.id) > 0);
  });
  const plans = all.plans.map((plan) => {
    const own = tasksOf.get(plan.id) ?? [];
    return { ...plan, done: own.filter((t) => t.done).length, total: own.length + refused('plans', plan.id) };
  });
  const linked = (e) => ({ ...e, agentId: link('agents', e.agentId), ...('runId' in e && { runId: link('runs', e.runId) }) });

  const state = {
    sources: reads.map((r) => (r.work ? { ...r.source, work: r.work } : r.source)), runs, agents, attempts, plans, tasks: all.tasks,
    needs: all.needs.map(linked), events: all.events.map(linked), interruptions: interruptions(attempts),
  };
  for (const list of Object.values(state)) list.sort(byTime);
  return { schema: SCHEMA, now: options.now, ...state };
}

const sourceOfId = (id) => id.split(':')[0];
const counts = (ids) => ids.reduce((n, id) => n.set(id, (n.get(id) ?? 0) + 1), new Map());

function read(raw, i, now) {
  try {
    return joinRepeats(readSnapshot(raw));
  } catch (error) {
    const known = isAdapterId(raw?.source?.id);
    const id = known ? raw.source.id : `unreadable-${i + 1}`;
    const source = { id, label: id, status: 'error', error: error.message, skipped: 1, readAt: now };
    return { source, refused: { runs: [], agents: [], plans: [] }, ...Object.fromEntries(KINDS.map((kind) => [kind, []])) };
  }
}

function latestOfEach(reads) {
  const byId = new Map();
  for (const r of reads) if (!(byId.get(r.source.id)?.source.readAt > r.source.readAt)) byId.set(r.source.id, r);
  return [...byId.values()];
}

// Entries told several times. Plans and tasks live in several worktrees, an
// attempt may be told by several files. Elsewhere a repeated id is a fault.
const JOIN = {
  plans: ([first, ...rest]) => {
    const { place, ...plan } = first;
    return { ...plan, places: unique([first, ...rest].map((p) => p.place)) };
  },
  tasks: (all, skip) => {
    const { place, done, tickedAt, laneAt, blocked, ...task } = all[0];
    // The same number under another title is another task: its tick is not believed, and counted.
    const told = all.filter((t) => sameWords(t.title, task.title));
    skip(all.filter((t) => t.done && !told.includes(t)).length);
    const open = told.filter((t) => !t.done).map((t) => t.place);
    const ticked = told.filter((t) => t.done && !open.includes(t.place)).map((t) => t.place);
    // For the estimates: the first tick of a place where it is done, the first start, a block.
    const first = (list) => (list.length ? Math.min(...list) : undefined);
    const timing = {
      tickedAt: first(told.filter((t) => t.done && ticked.includes(t.place)).map((t) => t.tickedAt).filter(Number.isFinite)),
      laneAt: first(told.map((t) => t.laneAt).filter(Number.isFinite)),
      blocked: told.find((t) => t.blocked)?.blocked,
    };
    const known = Object.fromEntries(Object.entries(timing).filter(([, v]) => v !== undefined));
    return { ...task, ...known, done: ticked.length > 0, doneIn: unique(ticked), openIn: unique(open) };
  },
  attempts: (told) => told.reduce((a, b) => ({
    ...a,
    startedAt: pick(Math.min, a.startedAt, b.startedAt),
    lastSignAt: pick(Math.max, a.lastSignAt, b.lastSignAt),
    evidence: [...new Map([...a.evidence, ...b.evidence].map((e) => [JSON.stringify(e), e])).values()],
    unread: a.unread + b.unread,
    asked: a.asked ?? b.asked,
    doing: b.doing ?? a.doing,
    files: unique([...a.files, ...b.files]),
  }), { ...told[0], evidence: [], files: [], unread: 0 }),
};
const sameWords = (a, b) => a.trim().replace(/\s+/g, ' ') === b.trim().replace(/\s+/g, ' ');
const unique = (list) => [...new Set(list.filter((v) => v !== null))].sort();
const pick = (best, a, b) => (a === null ? b : b === null ? a : best(a, b));

function joinRepeats(snapshot) {
  for (const kind of KINDS) {
    const groups = Map.groupBy(snapshot[kind], (e) => e.id);
    const skip = (count) => { snapshot.source.skipped += count; };
    const join = JOIN[kind] ?? (([first, ...rest]) => (skip(rest.length), first));
    snapshot[kind] = [...groups.values()].map((told) => join(told, skip));
  }
  return snapshot;
}

/** An attempt needs its agent and a task its plan; without them it is counted. */
function dropOrphans(r) {
  for (const [kind, parent, key] of [['attempts', 'agents', 'agentId'], ['tasks', 'plans', 'planId']]) {
    const ids = new Set(r[parent].map((e) => e.id));
    const kept = r[kind].filter((e) => ids.has(e[key]));
    r.source.skipped += r[kind].length - kept.length;
    r[kind] = kept;
  }
}
