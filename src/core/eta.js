// When the work of a plan, a project or all should end. Measured, never guessed:
// durations of finished tasks, from the first sign of the agent that took the task
// to the commit that ticked its box, drawn again many times on the agents at work now.
// Pure: same state, same `now`, same seed, same answer. docs/estimates.md says why.

const HOUR = 3_600_000;

export const ETA = Object.freeze({
  runs: 1000,
  seed: 20261202,
  window: 6, // hours of the throughput, the last weighing most
  least: 3, // durations below which nothing is estimated
  own: 8, // durations a change or a project needs to be its own pool
  trimFrom: 20, // durations from which those above the 95th percentile are dropped
  trimAt: 0.95,
});

// What makes a task wait for a person, as written in its title. Words, not meaning.
const PERSON = [
  [/\ba person\b|\bsomeone\b|\bhuman\b|\bby hand\b/i, 'asks a person'],
  [/\bLo[iï]c\b/i, 'names Loïc'],
  [/\bdecisions?\b|\bdecide[sd]?\b|\bto confirm\b/i, 'needs a decision'],
  [/\bsignatures?\b|\bsign(?:s|ed)?\b(?![- ](?:in|up|out)\b)|\bsign[- ]off\b|\bcountersign/i, 'needs a signature'],
  [/\bapprov(?:al|als|e|ed|es)\b|\bsign-?off\b|\b(?:go|ok|okay) (?:from|of)\b/i, 'needs an approval'],
];

/** Why a task waits for a person, or null. `people`: names to look for, besides Loïc. */
export function waitsFor(task, people = []) {
  if (task.blocked) return `blocked in its lane file: ${task.blocked}`;
  for (const [words, why] of PERSON) if (words.test(task.title)) return why;
  const named = people.find((name) => name && new RegExp(`(^|[^\\p{L}\\p{N}])${escape(name)}(?![\\p{L}\\p{N}])`, 'iu').test(task.title));
  return named ? `names ${named}` : null;
}

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Tasks that say a part of the plan is not known: they are neither work nor done. */
export const isGap = (task) => /:(?:shut|not-read|closed-[0-9a-f]{16})$/.test(task.id);

/**
 * Durations of finished tasks: `{ taskId, planId, project, ms }`. The start is the first
 * sign of an agent of the task (or a time its lane file gives), the end its tick.
 * A task without both ends, or with an end before its start, says nothing. Nor does a task
 * that waited for a person (`waitsFor`): its time is the person's, not an agent's.
 */
export function durationsOf({ tasks, agents }, people = []) {
  const starts = new Map();
  for (const a of agents) if (a.taskId && a.startedAt !== null && a.startedAt !== undefined) {
    starts.set(a.taskId, [...(starts.get(a.taskId) ?? []), a.startedAt]);
  }
  return tasks.flatMap((t) => {
    if (!t.done || !Number.isFinite(t.tickedAt) || waitsFor(t, people)) return [];
    const before = [...(starts.get(t.id) ?? []), ...(Number.isFinite(t.laneAt) ? [t.laneAt] : [])].filter((at) => at < t.tickedAt);
    if (!before.length) return [];
    return [{ taskId: t.id, planId: t.planId, project: t.project ?? null, ms: t.tickedAt - Math.min(...before) }];
  });
}

/** The value under which a share `p` of the sorted list lies (nearest rank). */
export function quantile(sorted, p) {
  if (!sorted.length) return null;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))];
}

/** From 20 durations on, those above the 95th percentile are dropped, and counted. */
export function trimmed(list) {
  const sorted = list.toSorted((a, b) => a - b);
  if (sorted.length < ETA.trimFrom) return { kept: sorted, dropped: 0, above: null };
  const above = quantile(sorted, ETA.trimAt);
  const kept = sorted.filter((ms) => ms <= above);
  return { kept, dropped: sorted.length - kept.length, above };
}

/**
 * Tasks ticked per hour over the last `window` hours, the last hour weighing `window`,
 * the one before `window - 1`, and so on. Gives `{ perHour, ticked }`.
 */
export function throughput(ticks, now, window = ETA.window) {
  let sum = 0;
  let weights = 0;
  let ticked = 0;
  for (let k = 0; k < window; k += 1) {
    const n = ticks.filter((at) => at <= now - k * HOUR && at > now - (k + 1) * HOUR).length;
    sum += (window - k) * n;
    weights += window - k;
    ticked += n;
  }
  return { perHour: sum / weights, ticked };
}

/** A small seeded random (mulberry32): the same seed draws the same numbers. */
export function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Monte Carlo: each run draws a duration from `pool` for each of `remaining` tasks and
 * gives it to the agent free first, among `lanes`. The finish of a run is its last end.
 * Gives `{ p50, p90 }` in milliseconds from now.
 */
export function simulate(pool, remaining, lanes, { runs = ETA.runs, seed = ETA.seed } = {}) {
  if (!remaining) return { p50: 0, p90: 0 };
  const draw = random(seed);
  const width = Math.max(1, Math.min(lanes, remaining));
  const ends = new Float64Array(runs);
  const free = new Float64Array(width);
  for (let r = 0; r < runs; r += 1) {
    free.fill(0);
    for (let i = 0; i < remaining; i += 1) {
      let first = 0;
      for (let l = 1; l < width; l += 1) if (free[l] < free[first]) first = l;
      free[first] += pool[Math.floor(draw() * pool.length)];
    }
    ends[r] = Math.max(...free);
  }
  ends.sort();
  return { p50: quantile(ends, 0.5), p90: quantile(ends, 0.9) };
}

export const confidence = (n) => (n < 10 ? 'low' : n < 30 ? 'medium' : 'high');

/**
 * One estimate. `tasks`: those of the plan, the project or all. `pools`: durations of
 * the change, of the project, of all, in that order of preference. `lanes`: tasks at work now.
 * `idle`: agents at work on no task, left out of the lanes. `unread`: sources of these tasks
 * that could not be read: their tasks are missing, so nothing is said to be done.
 */
export function estimate({ tasks, pools, lanes, idle = 0, unread = 0, now, people = [], ticks = tasks.map((t) => t.tickedAt), runs, seed }) {
  const gaps = tasks.filter(isGap);
  const real = tasks.filter((t) => !isGap(t));
  const done = real.filter((t) => t.done).length;
  const open = real.filter((t) => !t.done);
  const waiting = open.flatMap((t) => {
    const why = waitsFor(t, people);
    return why ? [{ task: t, why }] : [];
  });
  const remaining = open.length - waiting.length;
  const pace = throughput(ticks.filter(Number.isFinite), now);
  const base = { done, total: real.length, open: open.length, remaining, waiting, gaps: gaps.length, lanes, pace };
  const limits = [];
  if (waiting.length) limits.push(`${waiting.length} ${waiting.length === 1 ? 'task waits' : 'tasks wait'} for a person, not counted`);
  if (gaps.length) limits.push('a part of the tasks cannot be read');
  if (unread) limits.push(`${unread} ${unread === 1 ? 'source' : 'sources'} not read: ${unread === 1 ? 'its' : 'their'} tasks are missing`);
  const waited = real.filter((t) => t.done && waitsFor(t, people)).length;
  if (waited) limits.push(`${waited} finished ${waited === 1 ? 'task' : 'tasks'} waited for a person: ${waited === 1 ? 'its duration is' : 'their durations are'} left out`);
  if (idle) limits.push(`${idle} ${idle === 1 ? 'agent' : 'agents'} at work on no task, not counted`);

  if (!remaining) {
    const says = waiting.length ? 'nothing left for agents' : !gaps.length && !unread ? 'all done' : real.length ? 'done as far as can be read' : 'its tasks cannot be read';
    return { ...base, eta: null, says, limits };
  }
  const chosen = pools.find((p) => p.durations.length >= ETA.own) ?? pools.findLast((p) => p.durations.length >= ETA.least);
  if (!chosen) return { ...base, eta: null, says: 'not enough finished tasks yet', limits };

  const { kept, dropped, above } = trimmed(chosen.durations);
  const width = Math.max(1, lanes);
  if (!lanes) limits.push('nobody at work on it now: counted as one agent');
  if (chosen !== pools[0]) limits.push(`durations of ${chosen.name}: fewer than ${ETA.own} of its own`);
  if (dropped) limits.push(`${dropped} longest ${dropped === 1 ? 'duration' : 'durations'} dropped (above ${Math.round(above / 60_000)} min)`);
  const { p50, p90 } = simulate(kept, remaining, width, { runs, seed });
  const eta = { p50, p90, p50At: now + p50, p90At: now + p90, basedOn: kept.length, dropped, pool: chosen.name, confidence: confidence(kept.length), lanes: width };
  return { ...base, eta, says: null, limits };
}

/**
 * Every estimate of a state: `{ plans: Map(planId -> estimate), projects: Map(project -> estimate), all }`.
 * `people`: names of persons a task may wait for.
 */
export function forecast(state, { now = state.now, people = [], runs, seed } = {}) {
  const durations = durationsOf(state, people);
  const running = state.agents.filter((a) => a.state === 'running');
  // A lane is a task at work: several agents on one task (a retry, a reviewer) are one,
  // an agent on no task (a chat, a review) is none. The same for a plan, a project and all.
  const at = (scope) => {
    const ids = new Set(scope.map((t) => t.id));
    const on = running.filter((a) => a.taskId && ids.has(a.taskId));
    return { lanes: new Set(on.map((a) => a.taskId)).size, on };
  };
  const idleOf = (agents) => agents.filter((a) => !a.taskId).length;
  const projectOf = (x) => x.project ?? null;
  const tasksOf = Map.groupBy(state.tasks, (t) => t.planId);
  // A source with an error was not read, or not all of it: what it holds may be missing.
  const unread = state.sources.filter((s) => s.error);
  const unreadOf = (project) => unread.filter((s) => projectOf(s) === project).length;
  const names = [...new Set([...state.plans, ...state.agents, ...unread].map(projectOf).filter((p) => p !== null))];
  const all = { name: names.length ? 'all projects' : 'all plans', durations: durations.map((d) => d.ms) };
  const ofProject = (project) => (project === null ? all : { name: 'its project', durations: durations.filter((d) => d.project === project).map((d) => d.ms) });
  const options = { now, people, runs, seed };

  const plans = new Map(state.plans.map((plan) => {
    const tasks = tasksOf.get(plan.id) ?? [];
    const own = { name: 'this plan', durations: durations.filter((d) => d.planId === plan.id).map((d) => d.ms) };
    return [plan.id, estimate({ tasks, pools: [own, ofProject(projectOf(plan)), all], lanes: at(tasks).lanes, ...options })];
  }));
  const projects = new Map(names.map((project) => {
    const tasks = state.tasks.filter((t) => projectOf(t) === project);
    const idle = idleOf(running.filter((a) => projectOf(a) === project));
    return [project, estimate({ tasks, pools: [ofProject(project), all], lanes: at(tasks).lanes, idle, unread: unreadOf(project), ...options })];
  }));
  return { plans, projects, all: estimate({ tasks: state.tasks, pools: [all], lanes: at(state.tasks).lanes, idle: idleOf(running), unread: unread.length, ...options }) };
}
