// The load of this machine: processor, memory, disk, processes. It reads, and
// starts only programs that print: sysctl, memory_pressure, vm_stat, ps.
// Parsers are pure and take the text of a fixture as well as the real one.

import { execFile } from 'node:child_process';
import { readFile, statfs } from 'node:fs/promises';
import os from 'node:os';

/** Each processor's times, to compare two readings. */
export const cpuTimes = (cpus) => cpus.map(({ times }) => ({ busy: times.user + times.nice + times.sys + times.irq, all: times.user + times.nice + times.sys + times.irq + times.idle }));

/** The part of the processor used between two readings, 0 to 1, or null. */
export function cpuUse(before, after) {
  if (!before || !after || before.length !== after.length) return null;
  let busy = 0;
  let all = 0;
  for (const [i, b] of before.entries()) {
    busy += after[i].busy - b.busy;
    all += after[i].all - b.all;
  }
  return all > 0 ? Math.min(1, Math.max(0, busy / all)) : null;
}

const KB = 1024;

/** Linux /proc/meminfo: MemAvailable, and the swap. */
export function parseMeminfo(text) {
  const values = Object.fromEntries([...text.matchAll(/^(\w+):\s+(\d+)\s*kB$/gm)].map(([, name, v]) => [name, Number(v) * KB]));
  const ram = values.MemTotal && values.MemAvailable !== undefined ? { total: values.MemTotal, available: values.MemAvailable } : null;
  const swap = values.SwapTotal !== undefined && values.SwapFree !== undefined ? { total: values.SwapTotal, used: values.SwapTotal - values.SwapFree } : null;
  return { ram, swap };
}

/** Linux /proc/pressure/memory: the share of time some work waited for memory, last 10 s. */
export function parsePsi(text) {
  const some = text.match(/^some avg10=([\d.]+)/m);
  if (!some) return null;
  const waited = Number(some[1]);
  return waited >= 20 ? 'critical' : waited >= 5 ? 'warn' : 'normal';
}

/** macOS memory_pressure -Q: "System-wide memory free percentage: 66%". */
export function parseMemoryPressure(text) {
  const found = text.match(/memory free percentage:\s*(\d+(?:\.\d+)?)%/i);
  return found ? Number(found[1]) / 100 : null;
}

/** macOS sysctl kern.memorystatus_vm_pressure_level: 1, 2, 4. */
export const parsePressureLevel = (text) => ({ 1: 'normal', 2: 'warn', 4: 'critical' })[text.trim()] ?? null;

/** macOS vm_stat, when memory_pressure is missing: free, inactive, speculative and purgeable pages. */
export function parseVmStat(text) {
  const size = Number(text.match(/page size of (\d+) bytes/)?.[1]);
  if (!size) return null;
  const pages = (name) => Number(text.match(new RegExp(`^Pages ${name}:\\s+(\\d+)`, 'm'))?.[1] ?? 0);
  return size * (pages('free') + pages('inactive') + pages('speculative') + pages('purgeable'));
}

/** macOS sysctl vm.swapusage: "total = 4096.00M  used = 2360.94M  free = ...". */
export function parseSwapUsage(text) {
  const size = (name) => {
    const found = text.match(new RegExp(`${name} = ([\\d.]+)([KMGT])`));
    return found ? Number(found[1]) * KB ** (' KMGT'.indexOf(found[2])) : null;
  };
  const [total, used] = [size('total'), size('used')];
  return total === null || used === null ? null : { total, used: Math.min(used, total) };
}

/**
 * `ps -A -o args=`: how many Claude Code processes and test processes run.
 * Only counted: no command line is kept.
 */
export function countProcesses(text) {
  let claude = 0;
  let tests = 0;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    if (/(?:^|\/)claude(?:\s|$)/.test(line) || /@anthropic-ai\/claude-code\/cli/.test(line)) claude += 1;
    else if (/(?:^|[/\s])(?:vitest|workerd)(?:\s|$|\.)|\/vitest\/|(?:^|\/)node\S*\s(?:.*\s)?--test(?:\s|=|$)/.test(line)) tests += 1;
  }
  return { claude, tests };
}

/** The disk of a folder, from statfs. */
export const diskOf = (fs) => ({ total: fs.blocks * fs.bsize, available: Math.min(fs.bavail, fs.blocks) * fs.bsize });

const run = (file, args) => new Promise((resolve) => {
  execFile(file, args, { timeout: 5000, maxBuffer: 8 * 1024 * 1024, env: { PATH: '/usr/sbin:/usr/bin:/sbin:/bin', LC_ALL: 'C' } }, (error, stdout) => resolve(error ? null : stdout));
});
const read = (path) => readFile(path, 'utf8').catch(() => null);
const SYSTEM = { platform: process.platform, os, run, read, statfs: (path) => statfs(path).catch(() => null) };

/**
 * One reading of this machine. `before`: the processor times of the last one,
 * to tell the use between both; without it, two readings `wait` ms apart.
 * Gives `{ metrics, times }`. `system` is replaced by the tests.
 */
export async function measure({ root, before = null, wait = 500, now = Date.now, system = SYSTEM }) {
  const { platform, os: o } = system;
  let start = before;
  if (!start) {
    start = cpuTimes(o.cpus());
    await new Promise((r) => setTimeout(r, wait));
  }
  const times = cpuTimes(o.cpus());
  const [memory, disk, ps] = await Promise.all([
    platform === 'darwin' ? macMemory(system) : platform === 'linux' ? linuxMemory(system) : null,
    system.statfs(root),
    system.run('ps', ['-A', '-o', 'args=']),
  ]);
  const total = o.totalmem();
  return {
    times,
    metrics: {
      hostname: o.hostname(),
      os: `${{ darwin: 'macOS', linux: 'Linux', win32: 'Windows' }[platform] ?? platform} ${o.release()}`,
      cores: o.availableParallelism?.() ?? o.cpus().length,
      load: o.loadavg(),
      cpu: cpuUse(start, times),
      ram: memory?.ram ?? { total, available: o.freemem(), pressure: null },
      swap: memory?.swap ?? null,
      disk: disk ? diskOf(disk) : null,
      processes: ps === null ? null : countProcesses(ps),
      uptime: o.uptime(),
      readAt: now(),
    },
  };
}

async function macMemory({ os: o, run: exec }) {
  const total = o.totalmem();
  const [free, level, swap] = await Promise.all([exec('memory_pressure', ['-Q']), exec('sysctl', ['-n', 'kern.memorystatus_vm_pressure_level']), exec('sysctl', ['vm.swapusage'])]);
  let share = free === null ? null : parseMemoryPressure(free);
  if (share === null) {
    const stat = await exec('vm_stat', []);
    const available = stat === null ? null : parseVmStat(stat);
    share = available === null ? null : Math.min(1, available / total);
  }
  return {
    ram: { total, available: share === null ? o.freemem() : Math.round(share * total), pressure: level === null ? null : parsePressureLevel(level) },
    swap: swap === null ? null : parseSwapUsage(swap),
  };
}

async function linuxMemory({ read: readText }) {
  const [info, psi] = await Promise.all([readText('/proc/meminfo'), readText('/proc/pressure/memory')]);
  const { ram, swap } = info === null ? { ram: null, swap: null } : parseMeminfo(info);
  return { ram: ram && { ...ram, pressure: psi === null ? null : parsePsi(psi) }, swap };
}
