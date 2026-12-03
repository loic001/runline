// The machines as the page shows them. Pure.

import { diskFree, loadPerCore, nextMachine, ramFree } from '../../core/machines.js';
import { isLive } from './words.js';

/**
 * `{ list, many, next }`. `list`: the machines in the order of the config, each with
 * its agents (`working`, `quiet`, `agents`: the last bar of each agent of it).
 * `many`: more than one, so that chips and the machine filter are worth showing.
 * `work`: from workOf; each machine then carries its `work` (slots, items, leases, pace), and the list
 * says whether the coordinator answers.
 */
export function machinesOf(state, bars, work = null) {
  const machines = (state.machines ?? []).toSorted((a, b) => a.rank - b.rank);
  const last = new Map();
  for (const b of bars) if (!last.has(b.agentId) || last.get(b.agentId).from <= b.from) last.set(b.agentId, b);
  const byMachine = Map.groupBy(last.values(), (b) => b.machine);
  const list = machines.map((m) => {
    const agents = (byMachine.get(m.name) ?? []).toSorted((a, b) => b.to - a.to);
    return {
      ...m,
      cpu: m.metrics?.cpu ?? null,
      ram: ramFree(m.metrics) === null ? null : 1 - ramFree(m.metrics),
      disk: diskFree(m.metrics) === null ? null : 1 - diskFree(m.metrics),
      loadPerCore: loadPerCore(m.metrics),
      work: work?.answering ? work.machines.get(m.name) ?? null : null,
      agents,
      working: agents.filter((b) => b.look === 'running').length,
      quiet: agents.filter((b) => b.look === 'quiet').length,
    };
  });
  return { list, many: list.length > 1, next: list.length > 1 ? nextMachine(list) : null, ...(work && { coordinator: work }) };
}

const LOOK_WORDS = { ok: 'ok', busy: 'busy', saturated: 'full', unreachable: 'unreachable', reading: 'reading' };
export const machineWord = (look) => LOOK_WORDS[look] ?? look;

export const percent = (part) => (part === null || part === undefined ? '–' : `${Math.round(part * 100)} %`);

/** Bytes in GB or TB, one decimal under ten. */
export function size(bytes) {
  if (!Number.isFinite(bytes)) return '–';
  const [value, unit] = bytes >= 1e12 ? [bytes / 1e12, 'TB'] : bytes >= 1e9 ? [bytes / 1e9, 'GB'] : [bytes / 1e6, 'MB'];
  return `${value >= 10 ? Math.round(value) : Math.round(value * 10) / 10} ${unit}`;
}

export const loadWords = (m) => (m.metrics?.load && m.metrics.cores ? `load ${m.metrics.load[0].toFixed(1)} / ${m.metrics.cores} cores` : 'load not known');

export const live = (agents) => agents.filter((b) => isLive(b.look));
