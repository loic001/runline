// `runline work report` (task 6b.2): from the record of a run, tasks merged per hour, ready to
// merged, merged to each stage, idle slot time, failed attempts, usage, and where each item's time
// went, cause by cause, so that a speed-up is explained and not only stated. Pure: rows in,
// numbers and words out.
//
// Each item's time from ready (its first event: the coordinator saw its task open) to merged (its
// merge row) is cut at its events, and each piece goes to the cause its event names, refined by
// the attempt and merge rows: an attempt's own time is agent work, the rest of a `running` piece
// is the wait for the next tick. The pieces add up to the item's time by construction, and
// `unbalanced` lists any item for which they do not.

import { DEFAULT_RUNNER } from './runners.js';

/** Causes of the time from ready to merged, in the order they are told when equal. */
export const CAUSES = Object.freeze({
  work: 'agents at work',
  review: 'agents reviewing',
  fix: 'agents fixing',
  tick: 'waiting for the next tick',
  slots: 'no free slot',
  machine: 'no machine could take it',
  runner: 'no machine has an account of its runner',
  usage: 'usage pacing',
  owner: 'a folder owned by another item',
  order: 'order after another task',
  person: 'a person (held, stopped, paused)',
  'merge-queue': 'the merge queue',
  merge: 'suite and review of the merge',
  other: 'not recorded',
  'stage-work': 'deploy and check',
  approval: "a person's approval",
  'stopped-stage': 'a stopped stage',
  'stage-queue': 'waiting for the stage',
});
/** Agent time is the work itself, never a limiter. */
const AGENT = new Set(['work', 'review', 'fix']);
/** Two runs of one setting agree when each headline number is within a tenth of the other. */
export const REPEATABLE = 0.1;

const READY = new Set(['slots', 'machine', 'runner', 'usage', 'owner', 'person']);
const WAITING = { order: 'order', depends: 'order', owner: 'owner' };
const STAGE_ACTIVE = { deploying: 'stage-work', checking: 'stage-work', soaking: 'stage-work', 'awaiting-approval': 'approval', failed: 'stopped-stage', 'rolling-back': 'stopped-stage' };

const add = (causes, cause, ms) => {
  if (ms > 0) causes[cause] = (causes[cause] ?? 0) + ms;
};
const overlap = (a0, a1, b0, b1) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
const sum = (values) => values.reduce((a, b) => a + b, 0);

function quantiles(values) {
  const sorted = values.toSorted((a, b) => a - b);
  const n = sorted.length;
  if (!n) return { count: 0, median: null, p90: null };
  const median = n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
  return { count: n, median, p90: sorted[Math.ceil(0.9 * n) - 1] };
}

/**
 * When the coordinator read the end of an attempt: one clock, the coordinator's, as its order. A
 * row from before `endSeenAt` was written gives the end its machine said.
 */
const endOf = (attempt) => attempt.endSeenAt ?? attempt.life.endedAt;

/** The time of one piece of an item's life, [a, b), split by cause. */
function pieceCauses(event, a, b, { attempts, mergesOf }) {
  const causes = {};
  if (event.state === 'running') {
    const attempt = attempts.get(event.attempt);
    const agent = attempt ? overlap(a, b, attempt.orderedAt, endOf(attempt) ?? Infinity) : 0;
    add(causes, attempt?.kind ?? event.cause ?? 'work', agent);
    add(causes, 'tick', b - a - agent);
  } else if (['merge-queued', 'merging', 'merged', 'gone'].includes(event.state)) {
    // `gone` is stamped with the start of the tick that read the ticked task, which can come a few
    // milliseconds before the merge's own stamp of its push: that piece is the merge's
    const runs = mergesOf(event.item).map((m) => [m.life.startedAt ?? m.life.at, m.life.at]);
    const merging = sum(runs.map(([s, e]) => overlap(a, b, s, e)));
    const after = sum(runs.filter(([, e]) => e < b).map(([, e]) => overlap(a, b, e, b)));
    add(causes, 'merge', merging);
    add(causes, 'tick', Math.min(after, b - a - merging));
    add(causes, 'merge-queue', b - a - merging - Math.min(after, b - a - merging));
  } else if (event.state === 'ready') {
    add(causes, READY.has(event.cause) ? event.cause : 'other', b - a);
  } else if (event.state === 'waiting') {
    add(causes, WAITING[event.cause] ?? 'other', b - a);
  } else if (['held', 'stopped'].includes(event.state)) {
    add(causes, 'person', b - a);
  } else {
    add(causes, 'other', b - a);
  }
  return causes;
}

/** Where an item's time went from `start` until stage `stage` first passed a commit that holds it. */
function stageCauses({ start, reach, runs, stageEvents, holds }) {
  const causes = {};
  const marks = [...new Set([start, reach, ...stageEvents.map((e) => e.at).filter((at) => at > start && at < reach)])].sort((x, y) => x - y);
  for (let i = 0; i < marks.length - 1; i += 1) {
    const [a, b] = [marks[i], marks[i + 1]];
    const active = runs.filter((run) => holds(run.commit)).map((run) => run.events.filter((e) => e.at <= a).at(-1)).filter((e) => e && STAGE_ACTIVE[e.state]).at(-1);
    if (active) {
      add(causes, STAGE_ACTIVE[active.state], b - a);
      continue;
    }
    const before = stageEvents.filter((e) => e.at <= a);
    const lastPass = before.findLast((e) => e.state === 'passed')?.at ?? -Infinity;
    const lastFail = before.findLast((e) => ['failed', 'broken'].includes(e.state))?.at ?? -Infinity;
    add(causes, lastFail > lastPass ? 'stopped-stage' : 'stage-queue', b - a);
  }
  return causes;
}

/**
 * @typedef {{ name: 'fleet', history: { at: number, machines: Record<string, { slots: number, accounts: Partial<Record<import('./types.js').RunnerName, string>> }> }[] } | null} FleetRecord
 * @typedef {{ events: object[], attempts: import('./types.js').Attempt[], merges: import('./types.js').Merge[], stageRuns?: object[], usage: object[], fleet: FleetRecord, reviews?: Record<string, string> }} RunRecord  `reviews`: by project, why its reviews were not cross-runner (meta `reviews`)
 */

/**
 * @param {RunRecord} record  the rows of a state: events, attempts, merges, usage, and the meta row `fleet`
 * @param {{ from?: number, to?: number }} [window]  by default from the first item event to the last merge
 */
export function reportOf(record, window = {}) {
  const attempts = new Map(record.attempts.map((a) => [a.id, a]));
  const merges = record.merges.toSorted((a, b) => (a.life.at ?? 0) - (b.life.at ?? 0));
  const mergesOf = (item) => merges.filter((m) => m.item === item && ['merged', 'red'].includes(m.life.state));
  const events = record.events.toSorted((a, b) => a.at - b.at || (a.seq ?? 0) - (b.seq ?? 0));
  const itemEvents = new Map();
  for (const e of events) if (e.item) itemEvents.set(e.item, [...(itemEvents.get(e.item) ?? []), e]);
  const lastMerge = new Map(merges.filter((m) => m.life.state === 'merged').map((m) => [m.item, m]));

  const firstEvent = Math.min(...[...itemEvents.values()].map((list) => list[0].at));
  const from = window.from ?? firstEvent;
  const to = window.to ?? Math.max(from, ...[...lastMerge.values()].map((m) => m.life.at));
  const inWindow = [...lastMerge.values()].filter((m) => m.life.at >= from && m.life.at <= to);
  const unrecorded = inWindow.filter((m) => !itemEvents.has(m.item)).map((m) => m.item);

  // the release record: stage events in order, each stage's runs by commit, commits in merge order per project
  const stageEvents = events.filter((e) => !e.item && e.stage);
  const stageNames = [...new Set(stageEvents.map((e) => e.stage))];
  const order = new Map(merges.filter((m) => m.life.state === 'merged').map((m, i) => [`${m.project} ${m.life.commit}`, i]));
  const runsOf = (stage, project) => {
    const byCommit = new Map();
    for (const e of stageEvents.filter((one) => one.stage === stage && (one.project ?? project) === project)) byCommit.set(e.commit, [...(byCommit.get(e.commit) ?? []), e]);
    return [...byCommit].map(([commit, list]) => ({ commit, events: list }));
  };

  const items = [];
  const unbalanced = [];
  for (const merge of inWindow.filter((m) => itemEvents.has(m.item))) {
    const list = itemEvents.get(merge.item);
    const readyAt = list[0].at;
    const mergedAt = merge.life.at;
    const causes = {};
    for (let i = 0; i < list.length && list[i].at < mergedAt; i += 1) {
      const end = Math.min(list[i + 1]?.at ?? mergedAt, mergedAt);
      for (const [cause, ms] of Object.entries(pieceCauses(list[i], list[i].at, end, { attempts, mergesOf }))) add(causes, cause, ms);
    }
    const stages = {};
    const k = order.get(`${merge.project} ${merge.life.commit}`);
    const holds = (commit) => (order.get(`${merge.project} ${commit}`) ?? -1) >= k;
    let start = mergedAt;
    for (const stage of stageNames) {
      const own = stageEvents.filter((e) => e.stage === stage && (e.project ?? merge.project) === merge.project);
      const reach = own.find((e) => e.state === 'passed' && e.at >= start && holds(e.commit))?.at;
      if (reach === undefined) break;
      stages[stage] = { at: reach, causes: stageCauses({ start, reach, runs: runsOf(stage, merge.project), stageEvents: own, holds }) };
      if (sum(Object.values(stages[stage].causes)) !== reach - start) unbalanced.push(`${merge.item} to ${stage}`);
      start = reach;
    }
    if (sum(Object.values(causes)) !== mergedAt - readyAt) unbalanced.push(merge.item);
    items.push({ item: merge.item, readyAt, mergedAt, causes, stages });
  }

  // the items ready in the window that did not merge: stopped, or not finished, with their time so far
  const open = [...itemEvents].filter(([item, list]) => !lastMerge.has(item) && list[0].at <= to && list.at(-1).state !== 'gone')
    .map(([item, list]) => ({ item, state: list.at(-1).state === 'stopped' ? 'stopped' : 'unfinished', readyAt: list[0].at, soFar: to - list[0].at }))
    .sort((a, b) => a.readyAt - b.readyAt || (a.item < b.item ? -1 : 1));

  const total = sum(items.map((i) => i.mergedAt - i.readyAt));
  const tally = (list) => {
    const all = {};
    for (const causes of list) for (const [cause, ms] of Object.entries(causes)) add(all, cause, ms);
    const whole = sum(Object.values(all));
    const keys = Object.keys(CAUSES);
    return Object.entries(all).map(([cause, ms]) => ({ cause, ms, share: whole ? ms / whole : 0 }))
      .sort((a, b) => b.ms - a.ms || keys.indexOf(a.cause) - keys.indexOf(b.cause));
  };
  const waits = tally(items.map((i) => i.causes));
  const stageWaits = tally(items.flatMap((i) => Object.values(i.stages).map((s) => s.causes)));
  const limiter = waits.find((w) => !AGENT.has(w.cause)) ?? null;
  // an item waiting for the order of its plan waits for what its predecessors waited for: say that too
  const besideOrder = limiter?.cause === 'order' ? waits.find((w) => !AGENT.has(w.cause) && w.cause !== 'order') ?? null : null;

  const history = record.fleet?.history ?? [];
  const setting = history.filter((h) => h.at <= to).at(-1)?.machines ?? history[0]?.machines ?? {};
  const machinesOf = new Set([...history.flatMap((h) => Object.keys(h.machines)), ...record.attempts.map((a) => a.machine)]);
  const idle = [...machinesOf].sort().map((machine) => {
    const slotMs = sum(history.map((h, i) => (h.machines[machine]?.slots ?? 0) * overlap(from, to, h.at, history[i + 1]?.at ?? Infinity)));
    const busy = (a) => overlap(from, to, a.orderedAt, endOf(a) ?? to);
    const own = record.attempts.filter((a) => a.machine === machine);
    const busyMs = sum(own.map(busy));
    return {
      machine, slots: setting[machine]?.slots ?? null, slotMs, busyMs,
      idleShare: slotMs ? (slotMs - busyMs) / slotMs : null,
      lostMs: sum(own.filter((a) => ['failed', 'requeued'].includes(a.life.state)).map(busy)),
    };
  }).filter((m) => m.slotMs || m.busyMs);

  const count = (rows, key) => {
    const n = new Map();
    for (const row of rows) n.set(key(row), (n.get(key(row)) ?? 0) + 1);
    return [...n].map(([cause, c]) => ({ cause, count: c })).sort((a, b) => b.count - a.count || a.cause.localeCompare(b.cause));
  };
  const ended = record.attempts.filter((a) => (endOf(a) ?? a.orderedAt) >= from && (endOf(a) ?? a.orderedAt) <= to);
  const failed = count(ended.filter((a) => a.life.state === 'failed'), (a) => a.life.reason?.kind ?? 'unknown');
  const requeued = count(ended.filter((a) => a.life.state === 'requeued'), (a) => a.life.why ?? 'unknown');
  // a fix round is a fix attempt that ended; its cause is what it was told (runline-runners 3.5)
  const fixes = count(ended.filter((a) => a.kind === 'fix' && a.life.state !== 'requeued'), (a) => a.spec?.found?.cause ?? (a.spec?.findings?.length ? 'review' : 'unknown'));

  // what proved each merged task: its merge's records (its trailers), else those of the attempt it merged (runline-runners 5.3)
  const tested = inWindow.toSorted((a, b) => a.life.at - b.life.at).map((m) => ({
    item: m.item, commit: m.life.commit,
    evidence: (m.life.evidence ?? attempts.get(m.attempt)?.life.evidence ?? []).map(({ command, code, ms }) => ({ command, code, ms })),
  }));

  // a record from before accounts per runner kept one account per machine
  const accountOf = (sample) => sample.account ?? setting[sample.machine]?.accounts?.[DEFAULT_RUNNER] ?? setting[sample.machine]?.account ?? 'unknown';
  const usage = [];
  for (const sample of record.usage.filter((u) => u.at >= from && u.at <= to)) {
    let row = usage.find((u) => u.account === accountOf(sample));
    if (!row) usage.push((row = { account: accountOf(sample), costUsd: 0, tokens: 0, samples: 0 }));
    row.costUsd += sample.costUsd ?? 0;
    row.tokens += sample.tokens ? sample.tokens.input + sample.tokens.output + sample.tokens.cacheRead + sample.tokens.cacheWrite : 0;
    row.samples += 1;
  }
  usage.sort((a, b) => a.account.localeCompare(b.account));

  const toStage = stageNames.map((stage) => ({ stage, ...quantiles(items.filter((i) => i.stages[stage]).map((i) => i.stages[stage].at - i.mergedAt)) }))
    .filter((s) => s.count);

  const notes = [];
  if (unrecorded.length) notes.push(`${unrecorded.length} merged item(s) have no record of when they were ready (the state was rebuilt), left out: ${unrecorded.join(', ')}`);
  const agentMs = sum(waits.filter((w) => AGENT.has(w.cause)).map((w) => w.ms));
  if (total && agentMs / total < 0.1) notes.push(`agents took ${Math.round((100 * agentMs) / total)}% of the time from ready to merged: this number measures the loop and its waits, not the agents' work`);
  if (open.length) notes.push(`ready to merged counts merged items only: ${many(open.length, 'item')} stopped or not finished, listed apart with their time so far`);
  const other = waits.find((w) => w.cause === 'other');
  if (other) notes.push(`${fmt(other.ms)} of item time has no recorded cause (a record from before the causes were written, or an item with no integration head)`);

  return {
    window: { from, to }, setting: Object.fromEntries(Object.entries(setting).map(([m, v]) => [m, v.slots])),
    merged: items.length + unrecorded.length, perHour: to > from ? (items.length + unrecorded.length) / ((to - from) / 3_600_000) : null,
    readyToMerged: quantiles(items.map((i) => i.mergedAt - i.readyAt)), toStage,
    idle, failed, requeued, fixes, tested, usage, waits, stageWaits, limiter, besideOrder, items, open, unbalanced, notes,
    reviews: Object.entries(record.reviews ?? {}).map(([project, note]) => ({ project, note })),
  };
}

// ---------------------------------------------------------------- words

/** A duration in words: seconds under three minutes, minutes under three hours, then hours. */
export function fmt(ms) {
  if (ms === null || ms === undefined) return '-';
  if (ms < 180_000) return `${Math.round(ms / 1000)} s`;
  if (ms < 10_800_000) return `${(ms / 60_000).toFixed(1)} min`;
  return `${(ms / 3_600_000).toFixed(1)} h`;
}
const pct = (share) => (share === null ? '-' : `${Math.round(share * 100)}%`);
const iso = (ms) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
const label = (cause) => CAUSES[cause] ?? cause;
const many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const counts = (rows) => (rows.length ? rows.map((r) => `${r.cause} ${r.count}`).join(', ') : 'none');
const ledger = (rows) => {
  const width = Math.max(0, ...rows.map((r) => label(r.cause).length));
  return rows.map((r) => `  ${label(r.cause).padEnd(width)}  ${fmt(r.ms).padStart(9)}  ${pct(r.share).padStart(4)}`);
};

/** The report as the terminal prints it. */
export function reportLines(r) {
  const total = sum(r.items.map((i) => i.mergedAt - i.readyAt));
  return [
    `run: ${iso(r.window.from)} to ${iso(r.window.to)} UTC; slots ${settingWords(r.setting)}`,
    `${many(r.merged, 'task')} merged in ${fmt(r.window.to - r.window.from)}: ${r.perHour === null ? '-' : r.perHour.toFixed(1)} an hour`,
    `ready to merged: median ${fmt(r.readyToMerged.median)}, 90th percentile ${fmt(r.readyToMerged.p90)}`,
    ...openLines(r.open ?? []),
    ...r.toStage.map((s) => `merged to ${s.stage}: median ${fmt(s.median)}, 90th percentile ${fmt(s.p90)} (${many(s.count, 'item')})`),
    'idle slot time:',
    ...r.idle.map((m) => `  ${m.machine}  ${m.slots === null ? '? slots' : many(m.slots, 'slot')}  ${pct(m.idleShare)} idle (${fmt(m.slotMs - m.busyMs)} of ${fmt(m.slotMs)}), ${fmt(m.lostMs)} on attempts that failed or were lost`),
    `attempts failed: ${counts(r.failed)}; requeued without a failure: ${counts(r.requeued)}`,
    `fix rounds: ${counts(r.fixes ?? [])}`,
    ...(r.reviews ?? []).map(({ project, note }) => `reviews: ${project}: ${note}`),
    ...testedLines(r.tested ?? []),
    `usage: ${r.usage.length ? r.usage.map((u) => `${u.account} $${u.costUsd.toFixed(2)}${u.tokens ? ` and ${u.tokens} tokens` : ''} in ${many(u.samples, 'sample')}`).join('; ') : 'no agent reported usage'}`,
    `where the time went, ready to merged, over ${many(r.items.length, 'item')} (${fmt(total)}):`,
    ...ledger(r.waits),
    ...(r.stageWaits.length ? ['where the time went, merged to the last stage reached:', ...ledger(r.stageWaits)] : []),
    r.limiter ? `largest limiter: ${label(r.limiter.cause)}, ${fmt(r.limiter.ms)}, ${pct(r.limiter.ms / total)} of the time from ready to merged${r.besideOrder ? `; besides the order of the plan: ${label(r.besideOrder.cause)}, ${fmt(r.besideOrder.ms)}, ${pct(r.besideOrder.ms / total)}` : ''}` : 'largest limiter: none recorded',
    ...(r.unbalanced.length ? [`the waits of ${r.unbalanced.join(', ')} do not add up: a defect of the record, report it`] : []),
    ...r.notes.map((n) => `note: ${n}`),
  ];
}

/** Each merged task with the commands that proved it, their exit codes and times. */
function testedLines(tested) {
  if (!tested.length) return [];
  const width = Math.max(...tested.map((t) => t.item.length));
  const said = (evidence) => (evidence.length ? evidence.map((e) => `${e.command}: exit ${e.code}, ${fmt(e.ms)}`).join('; ') : 'nothing recorded');
  return ['tested, per merged task:', ...tested.map((t) => `  ${t.item.padEnd(width)}  ${said(t.evidence)}`)];
}

/** The items that did not merge, beside ready to merged. */
function openLines(open) {
  if (!open.length) return [];
  const stopped = open.filter((o) => o.state === 'stopped').length;
  const width = Math.max(...open.map((o) => o.item.length));
  return [
    `not merged: ${stopped} stopped and ${many(open.length - stopped, 'unfinished item')}, left out of ready to merged; their time so far:`,
    ...open.map((o) => `  ${o.item.padEnd(width)}  ${o.state}  ${fmt(o.soFar)}`),
  ];
}

const settingWords = (setting) => Object.entries(setting).map(([m, n]) => `${m} ${n}`).join(', ') || 'not recorded';

/** Two reports side by side: same setting (the same slots on the same machines) or not, and the numbers apart by more than a tenth. */
export function compareOf(a, b) {
  const sameSetting = JSON.stringify(a.setting) === JSON.stringify(b.setting);
  const headline = [['tasks per hour', a.perHour, b.perHour], ['ready to merged, median', a.readyToMerged.median, b.readyToMerged.median]];
  const apart = headline.filter(([, x, y]) => x !== null && y !== null && Math.abs(x - y) > REPEATABLE * Math.min(x, y)).map(([what, x, y]) => ({ what, a: x, b: y }));
  return { a, b, sameSetting, apart };
}

/** The comparison as the terminal prints it. */
export function compareLines({ a, b, sameSetting, apart }) {
  const waitOf = (r, cause) => r.waits.find((w) => w.cause === cause)?.ms ?? 0;
  const causes = [...new Set([...a.waits, ...b.waits].map((w) => w.cause))];
  const idleOf = (r) => {
    const slot = sum(r.idle.map((m) => m.slotMs));
    return slot ? (slot - sum(r.idle.map((m) => m.busyMs))) / slot : null;
  };
  const rows = [
    ['slots', settingWords(a.setting), settingWords(b.setting)],
    ['tasks merged', String(a.merged), String(b.merged)],
    ['tasks per hour', a.perHour?.toFixed(1) ?? '-', b.perHour?.toFixed(1) ?? '-'],
    ['ready to merged, median', fmt(a.readyToMerged.median), fmt(b.readyToMerged.median)],
    ['ready to merged, 90th', fmt(a.readyToMerged.p90), fmt(b.readyToMerged.p90)],
    ['idle slot time', pct(idleOf(a)), pct(idleOf(b))],
    ...causes.map((cause) => [label(cause), fmt(waitOf(a, cause)), fmt(waitOf(b, cause))]),
  ];
  const w0 = Math.max(...rows.map((r) => r[0].length));
  const w1 = Math.max(1, ...rows.map((r) => r[1].length));
  const table = [`${''.padEnd(w0)}  ${'A'.padEnd(w1)}  B`, ...rows.map(([what, x, y]) => `${what.padEnd(w0)}  ${x.padEnd(w1)}  ${y}`)];
  const show = (what, value) => (what === 'tasks per hour' ? value.toFixed(1) : fmt(value));
  let verdict;
  if (sameSetting) {
    verdict = apart.length
      ? [`not repeatable: these two runs of one setting differ by more than a tenth: ${apart.map((one) => `${one.what} ${show(one.what, one.a)} and ${show(one.what, one.b)}`).join('; ')}`]
      : ['the two runs of one setting agree within a tenth'];
  } else {
    const changed = causes.map((cause) => ({ cause, from: waitOf(a, cause), to: waitOf(b, cause) })).sort((x, y) => Math.abs(y.to - y.from) - Math.abs(x.to - x.from)).slice(0, 3);
    verdict = [
      a.perHour && b.perHour ? `B merges ${(b.perHour / a.perHour).toFixed(2)} times as many tasks an hour as A` : 'tasks per hour cannot be compared: a run merged nothing',
      `the waits that changed most: ${changed.map((c) => `${label(c.cause)} ${fmt(c.from)} to ${fmt(c.to)}`).join('; ')}`,
      `largest limiter: A ${a.limiter ? label(a.limiter.cause) : 'none'}, B ${b.limiter ? label(b.limiter.cause) : 'none'}`,
      ...(a.besideOrder || b.besideOrder ? [`besides the order of the plan: A ${a.besideOrder ? label(a.besideOrder.cause) : '-'}, B ${b.besideOrder ? label(b.besideOrder.cause) : '-'}`] : []),
    ];
  }
  return [...table, ...verdict];
}
