// Everything the page shows, from the state and the filter. Pure.

import { agentLook, crewWords, isLive, phaseLook } from './words.js';
import { NO_FILTER, barsOf, countLooks, filterBars, lanesOf, machineOfSource, marksOf } from './lanes.js';
import { stoppedGroups, withLater } from './stopped.js';
import { span } from './time.js';

const MOST_RUNS = 4;
const LATE = 90_000; // a source rests one minute at most

export function boardOf(state, { filter = NO_FILTER, stale = false } = {}) {
  const bars = withLater(barsOf(state, stale));
  const shown = filterBars(bars, filter);
  const tries = Map.groupBy(state.attempts, (t) => t.agentId);
  const looks = new Map(state.agents.map((a) => [a.id, agentLook(a, tries.get(a.id) ?? [], stale)]));
  const byId = new Map(state.agents.map((a) => [a.id, a]));
  const live = bars.filter((b) => isLive(b.look));
  const counted = filterBars(bars, { ...filter, looks: [] });
  return {
    bars, shown, counted, looks,
    tries: new Map([...tries].map(([id, list]) => [id, list.length])),
    lanes: lanesOf(state, shown),
    marks: marksOf(state),
    counts: countLooks(counted),
    live, crew: crewOf(live.map((b) => b.look)),
    stopped: stoppedGroups(bars),
    runs: runsOf(state, looks, stale),
    needs: needsOf(state, byId),
    plans: state.plans,
  };
}

/**
 * One need per question: the same words seen on several machines (the same needs file
 * read on each, or an agent's) are one, with `seen` (its machines, in the order of the
 * file of machines) and `copies`. The copy that can be answered here stands for it.
 */
function needsOf(state, agents) {
  const machineOf = machineOfSource(state);
  const rank = new Map((state.machines ?? []).map((m, i) => [m.name, m.rank ?? i]));
  const words = (n) => [n.title, n.detail ?? ''].map((t) => String(t).replace(/\s+/g, ' ').trim()).join('\n');
  const groups = Map.groupBy(state.needs.toSorted(needOrder), words);
  return [...groups.values()].map((copies) => {
    const one = copies.find((n) => n.id.startsWith('needs:')) ?? copies[0];
    const seen = [...new Set(copies.map((n) => machineOf(n.id)).filter(Boolean))].sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0));
    return { ...one, agent: agents.get(one.agentId) ?? null, seen, copies };
  });
}

/** The oldest first; needs of a file, which have no time, in the order of the file. */
const needOrder = (a, b) => (a.since ?? Infinity) - (b.since ?? Infinity) || (a.rank ?? Infinity) - (b.rank ?? Infinity) || 0;

const crewOf = (looks) => ({ working: looks.filter((l) => l === 'running').length, quiet: looks.filter((l) => l === 'quiet').length });

/** Runs with someone at work, else the last one with steps. */
function runsOf(state, looks, stale) {
  const agents = Map.groupBy(state.agents, (a) => a.runId);
  const runs = state.runs.map((run) => {
    const own = agents.get(run.id) ?? [];
    const phases = run.phases.map((phase) => {
      const inside = own.filter((a) => a.phaseId === phase.id).map((a) => looks.get(a.id));
      return { ...phase, look: phaseLook(phase, inside), note: phaseNote(inside) };
    });
    const at = phases.some((p) => isNow(p.look));
    for (const p of phases) p.here = run.endedAt === null && (at ? isNow(p.look) : p.id === run.phaseId && p.look !== 'ended');
    const crew = crewOf(own.map((a) => looks.get(a.id)));
    return { ...run, phases, crew, live: crew.working + crew.quiet > 0, last: false };
  }).sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0));
  if ([...looks.values()].some(isLive)) return runs.filter((r) => r.live).slice(0, MOST_RUNS);
  return runs.filter((r) => r.phases.length).slice(0, 1).map((r) => ({ ...r, last: !stale }));
}

const isNow = (look) => look === 'active' || look === 'quiet';

function phaseNote(looks) {
  const open = looks.filter((l) => ['partial', 'blocked', 'cut', 'unknown'].includes(l)).length;
  return [crewWords(crewOf(looks)), open && `${open} not finished`].filter(Boolean).join(', ');
}

/** One line per source: ok, part (something was not understood), bad, or off. */
export function sourceNotes({ sources }, pending, now) {
  const read = sources.map((s) => {
    const lines = s.skipped && `${s.skipped} ${s.skipped === 1 ? 'line' : 'lines'} not understood`;
    const age = now - s.readAt;
    const late = age > LATE && `last read ${span(age)} ago`;
    if (s.status === 'error') return { id: s.id, label: s.label, tone: 'bad', text: `cannot be read: ${s.error}` };
    if (s.status === 'absent') return { id: s.id, label: s.label, tone: 'off', text: 'nothing in this folder' };
    // Read, but not all of it: a folder of the project could not be.
    return { id: s.id, label: s.label, tone: lines || late || s.error ? 'part' : 'ok', text: [s.error, lines, late].filter(Boolean).join(', ') || 'read' };
  });
  return [...read, ...pending.map((id) => ({ id, label: id, tone: 'off', text: 'reading' }))];
}
