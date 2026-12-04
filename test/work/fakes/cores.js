// The smallest implementations that pass the contracts in test/work/contracts: each shows the
// seam can be met, and stands in for the real part in another part's tests. Not the real rules.
import { LEASE_MS, itemId } from '../../../src/work/core/types.js';
import { PROTOCOL, encode, parseReport, refusal } from '../../../src/work/core/protocol.js';

const OPEN = /^\s*- \[( |x)\] (\d+(?:\.\d+)+)\s+(.*)$/;

/** Part A: every open task is an item; the first open task of a change is ready, the others wait for the one before. */
export function fakeBuildQueue({ work, tasks }) {
  const items = [];
  for (const { change } of work.run) {
    let before = null;
    for (const line of (tasks[change] ?? '').split('\n')) {
      const [, tick, task, title] = line.match(OPEN) ?? [];
      if (!task || tick === 'x') continue;
      const id = itemId(work.project, change, task);
      items.push({ id, project: work.project, change, task, group: task.split('.')[0], title, folders: [], numbered: [], rank: items.length, wait: before ? { kind: 'order', after: before } : null });
      before = id;
    }
  }
  return { project: work.project, items, persons: [], refused: [] };
}

/** Part B: free slots only, roomiest first; lost machines lose their attempts. */
export function fakePlace({ now, startedAt, machines, live, runs }) {
  const out = [];
  for (const m of machines) {
    const since = Math.max(m.row.lastSyncAt ?? 0, startedAt);
    if (now - since > LEASE_MS) for (const a of live.filter((x) => x.machine === m.row.name)) out.push({ kind: 'stop', attempt: a.id, why: 'lost' });
  }
  const free = new Map(machines.filter((m) => Object.values(m.paces).some((pace) => pace.kind !== 'paused' && pace.kind !== 'none') && now - Math.max(m.row.lastSyncAt ?? 0, startedAt) <= LEASE_MS)
    .map((m) => [m.row.name, m.slots - live.filter((a) => a.machine === m.row.name).length]));
  const liveItems = new Set(live.map((a) => a.item));
  for (const { spec } of runs) {
    const item = spec.id.replace(/\/a\d+$/, '');
    if (liveItems.has(item)) continue;
    const [name, room] = [...free].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] ?? [];
    if (!room || room < 1) break;
    out.push({ kind: 'start', spec, machine: name });
    free.set(name, room - 1);
    liveItems.add(item);
  }
  return out;
}

/** Part C: the thresholds of work-usage, on the last sample. */
export function fakePace({ samples, now }) {
  const limit = samples.findLast((s) => s.limit);
  if (limit && (limit.limit.resetAt === null || limit.limit.resetAt > now)) return { kind: 'paused', resetAt: limit.limit.resetAt };
  const last = samples.findLast((s) => s.window);
  if (!last) return { kind: 'unread' };
  const { percent, name, resetAt } = last.window;
  if (percent >= 90) return { kind: 'none', percent, window: name, resetAt };
  if (percent >= 80) return { kind: 'half', percent, window: name };
  return { kind: 'free' };
}

export function fakeTotals(samples, now) {
  const day = new Date(now).toISOString().slice(0, 10);
  const sums = new Map();
  for (const s of samples) {
    const key = `${s.account}|${s.machine}`;
    const sum = sums.get(key) ?? { account: s.account, machine: s.machine, day: 0, week: 0, month: 0 };
    const cost = s.costUsd ?? 0;
    if (new Date(s.at).toISOString().slice(0, 10) === day) sum.day += cost;
    sum.week += cost;
    sum.month += cost;
    sums.set(key, sum);
  }
  return [...sums.values()];
}

/** Part D: one merge at a time, lowest rank first, one item. */
export function fakeNextMerges({ merges, ready }) {
  if (merges.some((m) => m.life.state === 'merging')) return [];
  const first = ready.toSorted((a, b) => a.item.rank - b.item.rank)[0];
  return first ? [{ item: first.item.id, attempt: first.attempt.id }] : [];
}

/** Part D: an attempt never acts; hold makes a control; the rest is refused. */
export function fakeDecide(request, view) {
  const acting = ['pause', 'resume', 'drain', 'retry', 'hold', 'approve', 'refuse'];
  if (!['status', 'items', 'log', ...acting].includes(request.verb)) return { ok: false, rule: `ctl does not know ${request.verb}` };
  if (acting.includes(request.verb) && request.caller.kind === 'attempt') return { ok: false, rule: 'an attempt never acts on the work' };
  if (request.verb === 'hold') {
    if (!view.items.some((i) => i.id === request.args.item)) return { ok: false, rule: `no item ${request.args.item}` };
    return { ok: true, effects: [{ kind: 'control', control: { item: request.args.item, kind: 'hold', reason: 'held', by: request.caller.name, at: view.now, afterAttempt: 0 } }], result: `${request.args.item} is held` };
  }
  return { ok: true, effects: [], result: request.verb };
}

/** Part E: the newest merge to the first stage, a passed commit to the next, one run a stage. */
export function fakeReleaseActions({ stages, runs, merged }) {
  const out = [];
  const passed = (stage) => runs.filter((r) => r.stage === stage && r.life.state === 'passed').sort((a, b) => b.seq - a.seq)[0]?.commit ?? null;
  const busy = (stage) => runs.some((r) => r.stage === stage && !['passed', 'failed', 'rolled-back', 'broken'].includes(r.life.state));
  const ran = (stage, commit) => runs.some((r) => r.stage === stage && r.commit === commit);
  for (const stage of stages) {
    if (busy(stage.name)) continue;
    const commit = stage.from === 'merges' ? merged.toSorted((a, b) => b.at - a.at)[0]?.commit : passed(stage.from);
    if (commit && !ran(stage.name, commit)) out.push({ kind: 'start', stage: stage.name, commit, waitsApproval: stage.approve.length > 0 });
  }
  return out;
}

/** Part B's sync, in memory: append the report, answer the stored orders or empty ones. */
export function fakeHandleSync(state, machine, line, now) {
  const got = parseReport(line, machine);
  if (!got.ok) return refusal(got.why);
  state.append('inbox', { machine, at: now, line });
  const stored = state.get('orders', machine);
  return stored ? stored.line : encode({ v: PROTOCOL, kind: 'orders', machine, at: now, run: [], stop: [], ack: { attempts: [], usage: 0, logs: [] }, drain: null });
}
