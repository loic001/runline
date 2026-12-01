// Everything the page shows, from the state and the filter. Pure.

import { agentLook, isLive, phaseLook } from './words.js';
import { NO_FILTER, barsOf, countLooks, filterBars, lanesOf, marksOf } from './lanes.js';
import { span } from './time.js';

const MOST_RUNS = 4;
const LATE = 90_000; // a source rests one minute at most

export function boardOf(state, { filter = NO_FILTER, stale = false } = {}) {
  const bars = barsOf(state, stale);
  const shown = filterBars(bars, filter);
  const tries = Map.groupBy(state.attempts, (t) => t.agentId);
  const looks = new Map(state.agents.map((a) => [a.id, agentLook(a, tries.get(a.id) ?? [], stale)]));
  const byId = new Map(state.agents.map((a) => [a.id, a]));
  return {
    bars, shown, looks,
    tries: new Map([...tries].map(([id, list]) => [id, list.length])),
    lanes: lanesOf(state, shown),
    marks: marksOf(state),
    counts: countLooks(filterBars(bars, { ...filter, looks: [] })),
    live: bars.filter((b) => isLive(b.look)),
    runs: runsOf(state, looks),
    needs: state.needs.map((n) => ({ ...n, agent: byId.get(n.agentId) ?? null })),
    plans: state.plans,
  };
}

/** Runs with someone at work, else the last one. Only those with steps. */
function runsOf(state, looks) {
  const agents = Map.groupBy(state.agents, (a) => a.runId);
  const runs = state.runs.filter((r) => r.phases.length).map((run) => {
    const own = agents.get(run.id) ?? [];
    const phases = run.phases.map((phase) => {
      const inside = own.filter((a) => a.phaseId === phase.id).map((a) => looks.get(a.id));
      return { ...phase, look: phaseLook(phase, inside), note: phaseNote(inside) };
    });
    const active = phases.some((p) => p.look === 'active');
    for (const p of phases) p.here = active ? p.look === 'active' : p.id === run.phaseId && p.look !== 'ended';
    return { ...run, phases, live: own.some((a) => isLive(looks.get(a.id))) };
  }).sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0));
  const live = runs.filter((r) => r.live);
  return (live.length ? live : runs.slice(0, 1)).slice(0, MOST_RUNS);
}

function phaseNote(looks) {
  const live = looks.filter(isLive).length;
  const open = looks.filter((l) => ['partial', 'blocked', 'cut', 'unknown'].includes(l)).length;
  return [live && `${live} live`, open && `${open} not finished`].filter(Boolean).join(', ');
}

/** One line per source: ok, part (something was not understood), bad, or off. */
export function sourceNotes({ sources }, pending, now) {
  const read = sources.map((s) => {
    const lines = s.skipped && `${s.skipped} ${s.skipped === 1 ? 'line' : 'lines'} not understood`;
    const age = now - s.readAt;
    const late = age > LATE && `last read ${span(age)} ago`;
    if (s.status === 'error') return { id: s.id, label: s.label, tone: 'bad', text: `cannot be read: ${s.error}` };
    if (s.status === 'absent') return { id: s.id, label: s.label, tone: 'off', text: 'nothing in this folder' };
    return { id: s.id, label: s.label, tone: lines || late ? 'part' : 'ok', text: [lines, late].filter(Boolean).join(', ') || 'read' };
  });
  return [...read, ...pending.map((id) => ({ id, label: id, tone: 'off', text: 'reading' }))];
}
