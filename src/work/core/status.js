// status.json (task 6.1): what the page reads of the work, written by the coordinator every 15 s
// by rename, schema versioned. Pure: the state's rows in, the file's value out. Every field is
// named in docs/contract.md, "status.json" (test/work/status.test.js holds them together).

import { LEASE_MS } from './types.js';
import { headroom, isLive, leaseOf } from './placement.js';
import { pace, totals } from './usage.js';
import { DEFAULT_RUNNER, accountsOf } from './runners.js';
import { liveStages, stageStatus } from './release.js';

export const STATUS_SCHEMA = 1;
/** The newest merges the file names, with where each is live. */
export const STATUS_MERGES = 100;

/**
 * @typedef {object} WorkStatus
 * @property {1} schema
 * @property {'work-status'} kind
 * @property {number} at
 * @property {{ machine: string, pid: number, startedAt: number }} coordinator
 * @property {{ name: string, account: string | null, slots: number, running: number, free: number, answering: boolean, lastSyncAt: number | null, metrics: object | null, away: string | null, drained: { by: string, why: string } | null, pace: import('./types.js').Pace, items: string[], leases: { attempt: string, item: string, expiresAt: number }[] }[]} machines
 * @property {{ id: string, project: string, change: string, task: string, title: string, state: string, cause: string | null, wait: import('./types.js').ItemWait | null, machine: string | null, attempt: string | null, failures: number, evidence: import('./types.js').Evidence[] }[]} items
 * @property {(import('./types.js').PersonWait & { project: string })[]} persons
 * @property {(import('./types.js').RefusedChange & { project: string })[]} refused
 * @property {(import('./types.js').WarnedChange & { project: string })[]} warned
 * @property {{ project: string, since: number, why: string[] }[]} stalled
 * @property {{ item: string, project: string, commit: string, at: number, live: string | null, evidence: Omit<import('./types.js').Evidence, 'tail'>[] }[]} merged
 * @property {{ project: string, stage: string, state: string, live: string | null, awaiting: string | null }[]} stages
 * @property {{ account: string, kind: string, day: number, week: number, month: number, unit: 'usd' | 'tokens', pace: import('./types.js').Pace }[]} usage
 */

const NO_ACCOUNT = { kind: 'none', percent: 100, window: 'no account', resetAt: null };

/**
 * @param {{
 *   now: number, coordinator: WorkStatus['coordinator'],
 *   fleet: { accounts: Record<string, { kind: string, monthlyCap: number | null, runner?: string }>, machines: { name: string, accounts: string[], slots?: number, work?: boolean, limits?: object | null }[] },
 *   machines: import('./types.js').MachineRow[], attempts: import('./types.js').Attempt[],
 *   projects: { project: string, stages: import('./types.js').Stage[], queue: import('./types.js').Queue }[],
 *   items: Record<string, { state: string, cause: string | null, machine?: string | null, attempt?: string | null }>,
 *   merges: import('./types.js').Merge[], stageRuns: import('./types.js').StageRun[], usage: (import('./types.js').UsageSample & { machine: string })[],
 *   cleared?: Record<string, number>,
 *   stalled?: { project: string, since: number, why: string[] }[],
 * }} rows  `cleared`: when a person last cleared the usage pause of each account;  `items`: the derived state of each item at the last tick (the meta row `items`)
 * @returns {WorkStatus}
 */
export function statusOf(rows) {
  const { now, coordinator, fleet, attempts, projects, items, merges, stageRuns, usage, stalled } = rows;
  // the page shows one account per machine: its account of the default runner, else the first it holds
  const shown = new Map(fleet.machines.map((m) => {
    const held = accountsOf(fleet, m);
    return [m.name, held[DEFAULT_RUNNER] ?? Object.values(held)[0] ?? null];
  }));
  const paces = new Map(Object.entries(fleet.accounts ?? {}).map(([label, account]) => [label, pace({
    samples: usage.filter((u) => u.account === label || (u.account === null && shown.get(u.machine) === label)),
    account: { label, kind: account.kind, monthlyCapUsd: account.monthlyCap ?? null }, now, clearedAt: rows.cleared?.[label] ?? null,
  })]));
  const live = attempts.filter(isLive);

  const machines = fleet.machines.map((m) => {
    const row = rows.machines.find((one) => one.name === m.name) ?? null;
    const mine = live.filter((a) => a.machine === m.name).sort((a, b) => (a.id < b.id ? -1 : 1));
    const slots = m.work === false ? 0 : m.slots ?? 0;
    const machinePace = paces.get(shown.get(m.name)) ?? NO_ACCOUNT;
    const answering = Boolean(row?.lastSyncAt) && now - row.lastSyncAt <= LEASE_MS;
    return {
      name: m.name, account: shown.get(m.name), slots, running: mine.length,
      free: headroom({ slots, running: mine.length, limits: m.limits ?? null, metrics: row?.metrics ?? null, measured: row?.measured, pace: machinePace, drained: Boolean(row?.drained), away: Boolean(row?.away), reachable: answering }),
      answering, lastSyncAt: row?.lastSyncAt ?? null, metrics: row?.metrics ?? null, away: row?.away ?? null,
      drained: row?.drained ? { by: row.drained.by, why: row.drained.why } : null,
      pace: machinePace,
      items: mine.map((a) => a.item),
      leases: row ? mine.map((a) => ({ attempt: a.id, item: a.item, expiresAt: leaseOf(row, a, coordinator.startedAt).expiresAt })) : [],
    };
  });

  const failures = (id) => attempts.filter((a) => a.item === id && a.life.state === 'failed').length;
  // what ran last to prove an item: its newest attempt that ran a command, or that attempt's merge after it (runline-runners 5.3)
  const mergeOf = new Map(merges.map((m) => [m.attempt, m]));
  const evidence = (id) => attempts.filter((a) => a.item === id).sort((a, b) => a.n - b.n)
    .flatMap((a) => [a.life.evidence, mergeOf.get(a.id)?.life.evidence])
    .filter((records) => records?.length).at(-1) ?? [];
  const itemsOut = projects.flatMap(({ queue }) => queue.items.map((item) => {
    const said = items[item.id];
    return {
      id: item.id, project: item.project, change: item.change, task: item.task, title: item.title,
      state: said?.state ?? (item.wait ? 'waiting' : 'ready'), cause: said?.cause ?? item.wait?.kind ?? null, wait: item.wait,
      machine: said?.machine ?? null, attempt: said?.attempt ?? null, failures: failures(item.id), evidence: evidence(item.id),
    };
  }));

  const liveOf = new Map(projects.flatMap(({ project, stages }) => [...liveStages({
    merges: merges.filter((m) => m.project === project), stages, runs: stageRuns.filter((r) => r.project === project),
  })]));
  const merged = merges.filter((m) => m.life.state === 'merged').sort((a, b) => b.life.at - a.life.at).slice(0, STATUS_MERGES)
    .map((m) => ({
      item: m.item, project: m.project, commit: m.life.commit, at: m.life.at, live: liveOf.get(m.item) ?? null,
      evidence: (m.life.evidence ?? []).map(({ command, code, ms, head, tree }) => ({ command, code, ms, head, tree })),
    }));

  const stages = projects.flatMap(({ project, stages: list }) => {
    const runs = stageRuns.filter((r) => r.project === project);
    return stageStatus({ stages: list, runs }).map((s) => {
      const waiting = runs.find((r) => r.stage === s.stage && r.life.state === 'awaiting-approval');
      return { project, stage: s.stage, state: s.state, live: s.live, awaiting: waiting?.commit ?? null };
    });
  });

  const sums = totals(usage, now);
  const usageOut = Object.entries(fleet.accounts ?? {}).map(([label, account]) => {
    const own = sums.filter((s) => s.account === label || (s.account === null && shown.get(s.machine) === label));
    const unit = own.some((s) => s.unit === 'usd') ? 'usd' : 'tokens';
    const sum = (period) => own.filter((s) => s.unit === unit).reduce((total, s) => total + s[period], 0);
    return { account: label, kind: account.kind, day: sum('day'), week: sum('week'), month: sum('month'), unit, pace: paces.get(label) };
  });

  return {
    schema: STATUS_SCHEMA, kind: 'work-status', at: now, coordinator,
    machines, items: itemsOut,
    persons: projects.flatMap(({ project, queue }) => queue.persons.map((p) => ({ project, ...p }))),
    refused: projects.flatMap(({ project, queue }) => queue.refused.map((r) => ({ project, ...r }))),
    warned: projects.flatMap(({ project, queue }) => (queue.warned ?? []).map((r) => ({ project, ...r }))),
    stalled: stalled ?? [],
    merged, stages, usage: usageOut,
  };
}
