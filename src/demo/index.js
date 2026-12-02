// Fictional adapters: the demo, the tests and the screenshots all use them.

import { SCHEMA, merge } from '../core/index.js';
import { readSource } from '../adapter.js';
import * as data from './data.js';

const MINUTE = 60_000;
const ENTRY_EVERY = 3 * MINUTE;
const slug = (text) => text.toLowerCase().replaceAll(' ', '-');

/** `start` fixes the past; agents at work keep giving signs after it. */
export function demoAdapters(start) {
  const at = (minutes) => start - minutes * MINUTE;
  const source = (id, label, ctx, more) => ({ id, label, status: 'ok', readAt: ctx.now(), ...more });
  const adapter = (id, label, read, more = {}) => ({
    id, label, detect: () => true, read: async (ctx) => ({ schema: SCHEMA, source: source(id, label, ctx), ...read(ctx) }), ...more,
  });

  const A = 'demo-agents';
  const readAgents = (ctx) => ({
    source: source(A, 'Agents', ctx, { skipped: 2 }),
    runs: data.runs.map((r) => ({
      id: `${A}:${r.id}`, title: r.title, startedAt: at(r.from), endedAt: r.to ? at(r.to) : null, outcome: r.to ? 'completed' : null,
      phases: r.phases.map((title) => ({ id: slug(title), title })),
    })),
    agents: data.agents.map(([name, run, phase, lane, task]) => ({
      id: `${A}:${slug(name)}`, label: name, runId: `${A}:${run}`, phaseId: slug(phase), lane, taskId: task && `demo-plans:${task}`,
    })),
    attempts: data.agents.flatMap(([name, , , , , asked, attempts]) => attempts.map(([from, last, end], i) => ({
      id: `${A}:${slug(name)}.${i + 1}`, agentId: `${A}:${slug(name)}`, asked,
      startedAt: at(from), lastSignAt: last ? at(last) : ctx.now(),
      evidence: end ? [evidence(end, at(last))] : [],
      doing: last ? null : data.doing[name], files: data.files[name] ?? [],
    }))),
  });
  const stepsOf = (attemptId) => (data.bare.some((name) => attemptId.startsWith(`${A}:${slug(name)}.`)) ? data.bareSteps : data.steps);
  const entries = (ctx, attemptId) => {
    const attempt = readAgents(ctx).attempts.find((t) => t.id === attemptId);
    if (!attempt) return null;
    const steps = stepsOf(attemptId);
    const list = [];
    for (let t = attempt.startedAt; t < attempt.lastSignAt; t += ENTRY_EVERY) {
      const [tool, title] = steps[list.length % steps.length];
      list.push({ id: `${A}:e${list.length + 1}`, at: t, tool, title, durationMs: tool && 9000 + 700 * list.length, ok: true, more: true });
    }
    const last = list.at(-1);
    if (!attempt.evidence.length) Object.assign(last, { ok: null, durationMs: null, title: attempt.doing ?? last.title });
    else if (attempt.evidence[0].kind === 'stopped') last.ok = false;
    return list;
  };
  const open = (ctx, attemptId, entryId) => {
    const i = (entries(ctx, attemptId) ?? []).findIndex((e) => e.id === entryId);
    if (i < 0) return null;
    const steps = stepsOf(attemptId);
    const [, , input, output] = steps[i % steps.length];
    return { input, output };
  };

  const P = 'demo-plans';
  const readPlans = () => ({
    plans: data.plans.map(([id, title]) => ({ id: `${P}:${id}`, title })),
    tasks: data.plans.flatMap(([plan, , tasks]) => tasks.flatMap(([id, title, doneIn, openIn, more = {}]) => [
      ...doneIn.map((place) => [place, true]), ...openIn.map((place) => [place, false]),
    ].map(([place, done]) => ({
      id: `${P}:${plan}:${id}`, planId: `${P}:${plan}`, title, done, place,
      ...(done && more.ticked && { tickedAt: at(more.ticked) }), ...(more.began && { laneAt: at(more.began) }), ...(more.blocked && { blocked: more.blocked }),
    })))),
  });

  const readEvents = () => ({
    needs: data.needs.map(([id, title, detail, since, agent]) => ({ id: `demo-git:${id}`, title, detail, since: at(since), agentId: `${A}:${slug(agent)}` })),
    events: data.events.map(([id, kind, title, when, run, agent]) => ({ id: `demo-git:${id}`, kind, title, at: at(when), runId: `${A}:${run}`, agentId: `${A}:${slug(agent)}` })),
  });

  return [
    adapter(A, 'Agents', readAgents, { activity: async (ctx, id) => entries(ctx, id), entry: async (ctx, id, entryId) => open(ctx, id, entryId) }),
    adapter(P, 'Plans', readPlans),
    adapter('demo-git', 'Commits', readEvents),
    adapter('demo-notes', 'Notes', () => { throw new Error('the notes file is not readable'); }),
  ];
}

function evidence(end, at) {
  if (typeof end === 'object') return { kind: 'stopped', at, cause: end.stopped };
  const outcome = { silent: null, review: 'done' }[end];
  return { kind: 'result', at, outcome: outcome === undefined ? end : outcome, proof: data.proof, note: data.notes[end] ?? null, summary: data.summaries[end], sections: data.sections[end] ?? [] };
}

export async function demoState(start, now = start) {
  const ctx = { root: '/', home: '/', now: () => now };
  const snapshots = await Promise.all(demoAdapters(start).map((a) => readSource(a, ctx)));
  return merge(snapshots, { now });
}
