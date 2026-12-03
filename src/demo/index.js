// Fictional adapters: the demo, the tests and the screenshots all use them.

import { SCHEMA, merge } from '../core/index.js';
import { readSource } from '../adapter.js';
import * as data from './data.js';
import { createFleet } from '../hosts/fleet.js';
import { joinMachines } from '../hosts/join.js';
import { withProject } from '../projects/adapters.js';
import { workSnapshot } from '../adapters/work.js';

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

/** The demo as two projects: the agents and plans in harbour, the commits in ferry. */
export const DEMO_PROJECTS = { list: [{ id: 'harbour', label: 'harbour' }, { id: 'ferry', label: 'ferry' }], people: [] };
const demoProjectOf = (adapterId) => ({ 'demo-git': 'ferry', 'demo-notes': null })[adapterId] ?? 'harbour';
/** `work`: with the work of the fleet, in harbour, as `runline --demo` shows it. */
export const demoProjectAdapters = (start, { work = true } = {}) => [...demoAdapters(start), ...(work ? [demoWork(start)] : [])].map((a) => withProject(a, demoProjectOf(a.id)));

function evidence(end, at) {
  if (typeof end === 'object') return { kind: 'stopped', at, cause: end.stopped };
  const outcome = { silent: null, review: 'done' }[end];
  return { kind: 'result', at, outcome: outcome === undefined ? end : outcome, proof: data.proof, note: data.notes[end] ?? null, summary: data.summaries[end], sections: data.sections[end] ?? [] };
}

/** The demo with its machines, once each has been read. `work`: with the work of the fleet too (an object is the options of `demoWork`). */
export async function demoMachinesState(start, now = start, { work = false } = {}) {
  const fleet = demoFleet(start, () => now);
  const read = new Promise((resolve) => {
    fleet.start(() => {
      if (fleet.machines().every((m) => m.look !== 'reading')) resolve();
    });
  });
  await read;
  fleet.stop();
  const ctx = { root: '/', home: '/', now: () => now };
  const snapshots = await Promise.all((work ? [...demoAdapters(start), demoWork(start, work === true ? {} : work)] : demoAdapters(start)).map((a) => readSource(a, ctx)));
  const joined = joinMachines({ local: { name: fleet.localName, snapshots }, remotes: fleet.remotes(), now });
  return { ...merge(joined, { now }), machines: fleet.machines() };
}

export async function demoState(start, now = start) {
  const ctx = { root: '/', home: '/', now: () => now };
  const snapshots = await Promise.all(demoAdapters(start).map((a) => readSource(a, ctx)));
  return merge(snapshots, { now });
}

/**
 * Invented machines for the demo: alpha, this one (the agents above), beta over ssh with
 * agents of its own and a task ticked there, and a laptop that does not answer.
 * The real fleet runs, with a fake reading and a fake ssh. `projects`: beta tells
 * the project of what it sends, as a runline reading runline.projects.json there does.
 */
export function demoFleet(start, now = Date.now, { projects = false } = {}) {
  const hosts = [
    { name: 'alpha', local: true },
    { name: 'beta', local: false, ssh: 'demo@beta', root: '/srv/harbour', runline: '/srv/runline/bin/runline.js', node: 'node', every: 15 },
    { name: 'laptop', local: false, ssh: 'demo@laptop', root: '/srv/harbour', runline: '/srv/runline/bin/runline.js', node: 'node', every: 15 },
  ];
  const wave = (now, period, low, high) => low + ((high - low) * (1 + Math.sin(now / period))) / 2;
  const GB = 1e9;
  const metrics = (now, { cores, load, cpu, ram, free, disk, claude, tests, hostname, os }) => ({
    hostname, os, cores, load: [load, load * 0.9, load * 0.8], cpu, ram: { total: ram * GB, available: free * GB, pressure: free / ram < 0.15 ? 'warn' : 'normal' },
    swap: { total: 4 * GB, used: 1.2 * GB }, disk: { total: disk * GB, available: disk * 0.38 * GB }, processes: { claude, tests }, uptime: 3 * 86_400, readAt: now,
  });
  const read = async ({ now }) => {
    const t = now();
    const load = wave(t, 40_000, 7.5, 11.5);
    return { times: null, metrics: metrics(t, { hostname: 'alpha.local', os: 'macOS 24.1.0', cores: 12, load, cpu: load / 13, ram: 32, free: wave(t, 50_000, 4.5, 7), disk: 1000, claude: 11, tests: 3 }) };
  };
  const at = (minutes, now) => now - minutes * MINUTE;
  const A = 'demo-agents';
  const beta = (now) => [
    {
      schema: SCHEMA, source: { id: A, label: 'Agents', status: 'ok', readAt: now },
      runs: [{ id: `${A}:checkout-ci`, title: 'Checkout CI', startedAt: at(70, now), phases: [] }],
      agents: [
        { id: `${A}:e2e-suite`, label: 'e2e suite', runId: `${A}:checkout-ci`, lane: 'tests' },
        { id: `${A}:load-test`, label: 'load test', runId: `${A}:checkout-ci`, lane: 'tests' },
        { id: `${A}:curve-fit`, label: 'curve fit', runId: `${A}:checkout-ci`, lane: 'tides', taskId: 'demo-plans:tide-tables:1.3' },
      ],
      attempts: [
        { id: `${A}:e2e-suite.1`, agentId: `${A}:e2e-suite`, startedAt: at(64, now), lastSignAt: now, doing: 'Run the payment pages in four browsers', asked: 'Run the end to end tests of checkout.' },
        { id: `${A}:load-test.1`, agentId: `${A}:load-test`, startedAt: at(40, now), lastSignAt: at(9, now), doing: 'Wait for the load report' },
        { id: `${A}:curve-fit.1`, agentId: `${A}:curve-fit`, startedAt: at(70, now), lastSignAt: at(31, now), evidence: [{ kind: 'result', at: at(31, now), outcome: 'done', proof: 'result line of the journal', summary: 'The tide curve is drawn from the tables.' }] },
      ],
    },
    { schema: SCHEMA, source: { id: 'demo-plans', label: 'Plans', status: 'ok', readAt: now }, plans: [{ id: 'demo-plans:tide-tables', title: 'Tide tables', place: 'main' }], tasks: [{ id: 'demo-plans:tide-tables:1.3', planId: 'demo-plans:tide-tables', title: 'Tide curve', done: true, place: 'main' }] },
  ];
  const stamp = (snapshot) => {
    const project = demoProjectOf(snapshot.source.id);
    if (!projects || !project) return snapshot;
    return Object.fromEntries(Object.entries(snapshot).map(([k, v]) => [k, k === 'source' ? { ...v, project } : Array.isArray(v) ? v.map((e) => ({ ...e, project })) : v]));
  };
  const ask = async (host, { now }) => {
    const t = now();
    if (host.name !== 'beta') throw new Error('ssh failed: connect to host laptop port 22: Operation timed out');
    const load = wave(t, 30_000, 3, 9);
    return { sentAt: t, gotAt: t, snapshots: beta(t).map(stamp), metrics: metrics(t, { hostname: 'beta', os: 'Linux 6.8.0', cores: 16, load, cpu: load / 17, ram: 64, free: wave(t, 45_000, 30, 44), disk: 2000, claude: 3, tests: 6 }) };
  };
  return createFleet({ hosts, root: '/', read, ask, now, localEvery: 2000 });
}

/**
 * The work of an invented fleet on project harbour, as the coordinator would write it for the page:
 * alpha and beta on one account that is at half pace, beta drained by maya and finishing what it
 * has, a laptop shown only. The times follow the clock, so the work stays alive. `age`: how old
 * the status is: past 60 seconds the coordinator is not answering.
 */
export function demoWork(start, { age = 5_000 } = {}) {
  const self = { id: 'demo-work', label: 'Work' };
  const status = (now) => {
    const sync = (seconds) => now - seconds * 1000;
    const item = (task, title, state, cause, more = {}) => ({ id: `harbour/${task}`, project: 'harbour', change: task.split('/')[0], task: task.split('/')[1], title, state, cause, wait: null, machine: null, attempt: null, failures: 0, ...more });
    const half = { kind: 'half', percent: 85, window: 'week' };
    const lease = (id, attempt) => ({ attempt: `harbour/${id}/${attempt}`, item: `harbour/${id}`, expiresAt: sync(4) + 180_000 });
    return {
      schema: 1, kind: 'work-status', at: now - age,
      coordinator: { machine: 'alpha', pid: 4242, startedAt: start - 3 * 3_600_000 },
      machines: [
        { name: 'alpha', account: 'main', slots: 3, running: 1, free: 0, answering: true, lastSyncAt: sync(4), away: null, drained: null, pace: half, items: ['harbour/tide-tables/1.10'], leases: [lease('tide-tables/1.10', 'a1')] },
        { name: 'beta', account: 'main', slots: 2, running: 1, free: 0, answering: true, lastSyncAt: sync(20), away: null, drained: { by: 'maya', why: 'its disk is nearly full' }, pace: half, items: ['harbour/harbour-map/1.1'], leases: [lease('harbour-map/1.1', 'a2')] },
        { name: 'laptop', account: null, slots: 0, running: 0, free: 0, answering: false, lastSyncAt: null, away: null, drained: null, pace: { kind: 'none', percent: 100, window: 'no account', resetAt: null }, items: [], leases: [] },
      ],
      items: [
        item('tide-tables/1.10', 'Spring tide colours', 'running', 'work', { machine: 'alpha', attempt: 'harbour/tide-tables/1.10/a1' }),
        item('harbour-map/1.1', 'Layers', 'running', 'work', { machine: 'beta', attempt: 'harbour/harbour-map/1.1/a2', failures: 1 }),
        item('harbour-map/1.2', 'Search', 'ready', 'usage'),
        item('harbour-map/1.3', 'Offline copy', 'waiting', 'order', { wait: { kind: 'order', after: 'harbour/harbour-map/1.2' } }),
        item('tide-tables/1.4', 'Low water alert', 'held', 'sam holds it until the sound and the hours are chosen'),
      ],
      persons: [], refused: [],
      merged: [
        { item: 'harbour/tide-tables/1.2', project: 'harbour', commit: 'b'.repeat(40), at: start - 61 * MINUTE, live: 'development' },
        { item: 'harbour/tide-tables/1.1', project: 'harbour', commit: 'a'.repeat(40), at: start - 108 * MINUTE, live: 'production' },
      ],
      stages: [], usage: [],
    };
  };
  return {
    ...self, detect: () => true,
    read: async (ctx) => workSnapshot(status(ctx.now()), ctx, self, (change, task) => `demo-plans:${change}:${task}`),
  };
}
