// The state as lanes of bars. One bar per attempt.

import { attemptLook, isLive, LOOKS } from './words.js';

export const NO_FILTER = { text: '', looks: [], run: null, machine: null };

/** Source id -> name of its machine. Null for all when no machine is read. */
export function machineOfSource(state) {
  const machines = state.machines ?? [];
  const here = machines.find((m) => m.local)?.name ?? null;
  const of = new Map(state.sources.map((s) => [s.id, s.machine ?? here]));
  return (id) => of.get(id.split(':')[0]) ?? here;
}

export function barsOf(state, stale = false) {
  const agents = new Map(state.agents.map((a) => [a.id, a]));
  const runs = new Map(state.runs.map((r) => [r.id, r]));
  const tasks = new Map(state.tasks.map((t) => [t.id, t]));
  const waiting = new Set(state.needs.map((n) => n.agentId));
  const last = new Map(state.attempts.map((t) => [t.agentId, t.id])); // attempts come in order
  const machineOf = machineOfSource(state);
  const many = (state.machines ?? []).length > 1; // then the name of a machine finds its agents

  return state.attempts.flatMap((attempt) => {
    const from = attempt.startedAt ?? attempt.lastSignAt;
    if (from === null) return [];
    const agent = agents.get(attempt.agentId);
    const run = runs.get(agent.runId) ?? null;
    const look = attemptLook(attempt, stale);
    const end = attempt.endedAt ?? (look === 'running' ? state.now : attempt.lastSignAt) ?? from;
    const waits = waiting.has(agent.id) && last.get(agent.id) === attempt.id;
    const found = attempt.evidence.findLast((e) => e.kind === 'result')?.note;
    const note = [look === 'partial' || look === 'blocked' ? look : null, found, waits ? 'waits for you' : null].filter(Boolean).join(', ');
    return [{
      id: attempt.id, agentId: agent.id, runId: run?.id ?? null, agent, attempt, look, note, resumed: last.get(agent.id) !== attempt.id,
      label: agent.label, lane: agent.lane, run: run?.title ?? null, machine: agent.machine ?? machineOf(agent.id),
      from, to: Math.max(from, end), tail: look === 'quiet' ? state.now : null,
      words: [agent.label, agent.lane, run?.title, tasks.get(agent.taskId)?.title, many && (agent.machine ?? machineOf(agent.id))].filter(Boolean).join('\n').toLowerCase(),
    }];
  });
}

export function filterBars(bars, { text, looks, run, machine = null }) {
  const asked = text.trim().toLowerCase();
  return bars.filter((b) => b.words.includes(asked) && (!looks.length || looks.includes(b.look)) && (!run || b.runId === run) && (!machine || b.machine === machine));
}

export const barsIn = (bars, { from, to }) => bars.filter((b) => (b.tail ?? b.to) >= from && b.from <= to);

export function countLooks(bars) {
  const counts = Object.fromEntries(LOOKS.map((l) => [l, 0]));
  for (const b of bars) counts[b.look] += 1;
  return counts;
}

/** The latest run first; inside a run, lanes by their first start. This order does not move while agents work. */
export function lanesOf(state, bars) {
  // Agents of two machines never share a lane.
  const groups = Map.groupBy(bars, (b) => JSON.stringify(b.machine === null ? [b.runId, b.lane] : [b.runId, b.lane, b.machine]));
  const starts = new Map();
  for (const b of bars) starts.set(b.runId, Math.min(starts.get(b.runId) ?? Infinity, b.from));
  const runStart = new Map(state.runs.map((r) => [r.id, r.startedAt]));
  const begin = (runId) => runStart.get(runId) ?? starts.get(runId);
  return [...groups].map(([id, own]) => {
    const { lane, run, runId, machine } = own[0];
    const sorted = own.toSorted((a, b) => a.from - b.from);
    return { id, runId, machine, title: lane ?? run ?? 'Agents', run: lane ? run : null, bars: sorted, from: sorted[0].from, live: own.some((b) => isLive(b.look)) };
  }).sort((a, b) => begin(b.runId) - begin(a.runId) || (a.runId ?? '').localeCompare(b.runId ?? '') || a.from - b.from);
}

export const firstStart = (bars) => (bars.length ? Math.min(...bars.map((b) => b.from)) : null);
export const lastEnd = (bars) => (bars.length ? Math.max(...bars.map((b) => b.to)) : null);

/** The bar an arrow key goes to. */
export function neighbour(lanes, id, direction) {
  const all = lanes.flatMap((l) => l.bars);
  const here = lanes.findIndex((l) => l.bars.some((b) => b.id === id));
  if (here < 0) return all.length ? all.reduce((a, b) => (b.from > a.from ? b : a)).id : null;
  const { bars } = lanes[here];
  const i = bars.findIndex((b) => b.id === id);
  if (direction === 'left' || direction === 'right') return (bars[i + (direction === 'right' ? 1 : -1)] ?? bars[i]).id;
  const next = lanes[here + (direction === 'down' ? 1 : -1)];
  if (!next) return id;
  const far = (b) => Math.abs(b.from - bars[i].from);
  return next.bars.reduce((a, b) => (far(b) < far(a) ? b : a)).id;
}

/** What happened at one moment, across lanes. */
export function marksOf(state) {
  const cuts = state.interruptions.map(({ id, at, attemptIds: ids, causes }) => ({
    id, kind: 'cut', at, ids,
    text: `${ids.length} ${ids.length === 1 ? 'agent' : 'agents'} cut${causes.length ? `: ${causes.join('; ')}` : ', cause unknown'}`,
  }));
  const commits = state.events.filter((e) => e.kind === 'commit').map(({ id, at, title }) => ({ id, kind: 'commit', at, ids: [], text: title }));
  return [...cuts, ...commits];
}
