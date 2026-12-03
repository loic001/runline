// Machines: what a reading of one says, how full it is, and where the next task
// should go. Pure: runs in Node and in the page. The limits, the headroom and the order
// of machines are the ones placement uses (src/work/core/placement.js), so the page and
// the coordinator pick the same machine.

import { LIMITS, PER_ATTEMPT, PRESSURES, byRoom, diskFree, headroom as attemptsRoom, loadPerCore, overLimits, ramFree, roomShare } from '../work/core/placement.js';

export { LIMITS, PRESSURES, diskFree, loadPerCore, ramFree };
export const MACHINE_LOOKS = ['ok', 'busy', 'saturated', 'unreachable', 'reading'];
export const HISTORY = 60;

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const number = (v, min = 0, max = Number.MAX_SAFE_INTEGER) => (Number.isFinite(v) && v >= min && v <= max ? v : null);
const words = (v, max = 100) => (typeof v === 'string' && v.length ? v.slice(0, max) : null);
const pair = (raw, a, b) => {
  if (!isObject(raw)) return null;
  const [x, y] = [number(raw[a]), number(raw[b])];
  return x === null || y === null || x > y ? null : { [a]: x, [b]: y };
};

/** The metrics of a machine, from anywhere: unknown fields are dropped, a wrong one becomes null. */
export function readMetrics(raw) {
  if (!isObject(raw)) return null;
  const ram = isObject(raw.ram) ? pair(raw.ram, 'available', 'total') : null;
  const load = Array.isArray(raw.load) && raw.load.length === 3 && raw.load.every((v) => number(v) !== null) ? raw.load : null;
  const processes = isObject(raw.processes) ? { claude: number(raw.processes.claude), tests: number(raw.processes.tests) } : null;
  return {
    hostname: words(raw.hostname),
    os: words(raw.os),
    cores: Number.isInteger(raw.cores) && raw.cores > 0 && raw.cores < 10_000 ? raw.cores : null,
    load,
    cpu: number(raw.cpu, 0, 1),
    ram: ram && { ...ram, pressure: PRESSURES.includes(raw.ram.pressure) ? raw.ram.pressure : null },
    swap: isObject(raw.swap) ? pair(raw.swap, 'used', 'total') : null,
    disk: isObject(raw.disk) ? pair(raw.disk, 'available', 'total') : null,
    processes: processes && (processes.claude !== null || processes.tests !== null) ? processes : null,
    uptime: number(raw.uptime),
    readAt: number(raw.readAt),
  };
}

const percent = (part) => `${Math.round(part * 100)} %`;
const SAY = {
  loadPerCore: (m) => `load ${round(m.load[0])} for ${m.cores} cores`,
  ramFree: (m) => `${percent(ramFree(m))} of the RAM available`,
  pressure: (m) => `memory pressure ${m.ram.pressure}`,
  diskFree: (m) => `${percent(diskFree(m))} of the disk free`,
};

/** `{ look, why }`: ok, busy, saturated, unreachable, or reading before the first answer. */
export function machineLook({ reachable, metrics }) {
  if (!reachable) return { look: 'unreachable', why: 'It does not answer.' };
  if (!metrics) return { look: 'reading', why: 'Not read yet.' };
  for (const look of ['saturated', 'busy']) {
    const over = saidOver(metrics, look);
    if (over.length) return { look, why: `${capital(over.join(', '))}.` };
  }
  return { look: 'ok', why: 'Below every limit.' };
}

const saidOver = (metrics, look) => overLimits(metrics, look).map((name) => SAY[name](metrics));

/** Room left, 0 to 1, the scarcer of processor and memory: placement's `roomShare`. */
export const headroom = roomShare;

/** How many attempts the page would see a machine take: placement's headroom, with no slot limit. */
const pageRoom = (metrics) => attemptsRoom({
  slots: Infinity, running: 0, limits: null, metrics, measured: { loadPerAttempt: PER_ATTEMPT.load, memoryPerAttempt: PER_ATTEMPT.memory },
  pace: { kind: 'free' }, drained: false, away: false, reachable: true,
});

/**
 * Where to send the next task: the reachable machine, not saturated, with room for one more
 * attempt, in placement's order (ok before busy, then the most attempts' room, then the name).
 * The page knows no slot of a machine: room counts the processor and the memory.
 * `machines`: `{ name, reachable, metrics }`. Gives `{ name, why }`, or `{ name: null, why }`.
 */
export function nextMachine(machines) {
  const told = machines.map((m) => ({ ...m, ...machineLook(m), room: m.metrics ? pageRoom(m.metrics) : 0 }));
  const open = told.filter((m) => (m.look === 'ok' || m.look === 'busy') && m.room > 0);
  if (!machines.length) return { name: null, why: 'No machine is known.' };
  if (!open.length) {
    const reached = told.filter((m) => m.look !== 'unreachable' && m.look !== 'reading');
    if (!reached.length) return { name: null, why: 'No machine answers yet.' };
    return { name: null, why: 'Every machine that answers is saturated: wait, or free one.' };
  }
  const best = open.map((m) => ({ ...m, busy: m.look === 'busy' })).toSorted(byRoom(null))[0];
  const m = best.metrics;
  const ram = m.ram.available >= 1e9 ? `${round(m.ram.available / 1e9)} GB of RAM available` : `${percent(ramFree(m))} of the RAM available`;
  const most = open.length > 1 ? 'has the most room' : 'is the only one with room';
  const though = best.busy ? `, though it is busy (${saidOver(m, 'busy').join(', ')})` : '';
  return { name: best.name, why: `${best.name} ${most}${though}: load ${round(m.load[0])} for ${m.cores} cores, ${ram}.` };
}

const round = (v) => (v >= 10 ? String(Math.round(v)) : String(Math.round(v * 10) / 10));
const capital = (text) => text[0].toUpperCase() + text.slice(1);

/** One point of the history: processor and memory used, 0 to 1, and load by core. */
export const sampleOf = (metrics) => ({
  readAt: metrics.readAt,
  cpu: metrics.cpu,
  ram: ramFree(metrics) === null ? null : 1 - ramFree(metrics),
  load: loadPerCore(metrics),
});
