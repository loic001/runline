// Machines: what a reading of one says, how full it is, and where the next task
// should go. Pure: runs in Node and in the page.

/**
 * A machine is saturated from the first of these that holds, busy from the
 * first of the second list. The load is the one of the last minute, by core.
 */
export const LIMITS = {
  saturated: { loadPerCore: 1.5, ramFree: 0.10, diskFree: 0.05, pressure: 'critical' },
  busy: { loadPerCore: 0.8, ramFree: 0.25, diskFree: 0.10, pressure: 'warn' },
};
export const MACHINE_LOOKS = ['ok', 'busy', 'saturated', 'unreachable', 'reading'];
export const HISTORY = 60;
export const PRESSURES = ['normal', 'warn', 'critical'];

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

/** Load of the last minute by core, or null. */
export const loadPerCore = (m) => (m?.load && m.cores ? m.load[0] / m.cores : null);
/** The part of the RAM that is available, 0 to 1, or null. */
export const ramFree = (m) => (m?.ram?.total ? m.ram.available / m.ram.total : null);
export const diskFree = (m) => (m?.disk?.total ? m.disk.available / m.disk.total : null);

const percent = (part) => `${Math.round(part * 100)} %`;
const RULES = [
  ['loadPerCore', loadPerCore, (v, limit) => v > limit, (v, m) => `load ${round(m.load[0])} for ${m.cores} cores`],
  ['ramFree', ramFree, (v, limit) => v < limit, (v) => `${percent(v)} of the RAM available`],
  ['pressure', (m) => m?.ram?.pressure ?? null, (v, limit) => PRESSURES.indexOf(v) >= PRESSURES.indexOf(limit), (v) => `memory pressure ${v}`],
  ['diskFree', diskFree, (v, limit) => v < limit, (v) => `${percent(v)} of the disk free`],
];

/** `{ look, why }`: ok, busy, saturated, unreachable, or reading before the first answer. */
export function machineLook({ reachable, metrics }) {
  if (!reachable) return { look: 'unreachable', why: 'It does not answer.' };
  if (!metrics) return { look: 'reading', why: 'Not read yet.' };
  for (const look of ['saturated', 'busy']) {
    const over = overLimits(metrics, look);
    if (over.length) return { look, why: `${capital(over.join(', '))}.` };
  }
  return { look: 'ok', why: 'Below every limit.' };
}

const overLimits = (metrics, look) => RULES.flatMap(([name, of, beyond, say]) => {
  const v = of(metrics);
  return v !== null && beyond(v, LIMITS[look][name]) ? [say(v, metrics)] : [];
});

/**
 * Room left, 0 to 1: the scarcer of the processor and the memory, each measured
 * up to its saturation. Null when it cannot be told.
 */
export function headroom(metrics) {
  const load = loadPerCore(metrics);
  const ram = ramFree(metrics);
  if (load === null || ram === null) return null;
  const cpuRoom = 1 - load / LIMITS.saturated.loadPerCore;
  const ramRoom = (ram - LIMITS.saturated.ramFree) / (1 - LIMITS.saturated.ramFree);
  return Math.max(0, Math.min(1, cpuRoom, ramRoom));
}

/**
 * Where to send the next task: the reachable machine, not saturated, ok before
 * busy (room counts only the processor and the memory, not the disk nor the
 * pressure that make a machine busy), then with the most room.
 * `machines`: `{ name, reachable, metrics }`. Gives `{ name, why }`, or `{ name: null, why }`.
 */
export function nextMachine(machines) {
  const told = machines.map((m) => ({ ...m, ...machineLook(m), room: headroom(m.metrics) }));
  const open = told.filter((m) => m.look === 'ok' || m.look === 'busy').filter((m) => m.room !== null);
  if (!machines.length) return { name: null, why: 'No machine is known.' };
  if (!open.length) {
    const reached = told.filter((m) => m.look !== 'unreachable' && m.look !== 'reading');
    if (!reached.length) return { name: null, why: 'No machine answers yet.' };
    return { name: null, why: 'Every machine that answers is saturated: wait, or free one.' };
  }
  const busy = (m) => (m.look === 'busy' ? 1 : 0);
  const best = open.toSorted((a, b) => busy(a) - busy(b) || b.room - a.room || freeCores(b.metrics) - freeCores(a.metrics) || a.name.localeCompare(b.name))[0];
  const m = best.metrics;
  const ram = m.ram.available >= 1e9 ? `${round(m.ram.available / 1e9)} GB of RAM available` : `${percent(ramFree(m))} of the RAM available`;
  const most = open.length > 1 ? 'has the most room' : 'is the only one with room';
  const though = best.look === 'busy' ? `, though it is busy (${overLimits(m, 'busy').join(', ')})` : '';
  return { name: best.name, why: `${best.name} ${most}${though}: load ${round(m.load[0])} for ${m.cores} cores, ${ram}.` };
}

const freeCores = (m) => m.cores - m.load[0];
const round = (v) => (v >= 10 ? String(Math.round(v)) : String(Math.round(v * 10) / 10));
const capital = (text) => text[0].toUpperCase() + text.slice(1);

/** One point of the history: processor and memory used, 0 to 1, and load by core. */
export const sampleOf = (metrics) => ({
  readAt: metrics.readAt,
  cpu: metrics.cpu,
  ram: ramFree(metrics) === null ? null : 1 - ramFree(metrics),
  load: loadPerCore(metrics),
});
