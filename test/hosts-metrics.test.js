import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  countProcesses, cpuTimes, cpuUse, diskOf, measure, parseMeminfo, parseMemoryPressure, parsePressureLevel, parsePsi, parseSwapUsage, parseVmStat,
} from '../src/hosts/metrics.js';
import { readMetrics } from '../src/core/machines.js';

const fixture = (name) => readFileSync(join(import.meta.dirname, 'fixtures/machines', name), 'utf8');
const GB = 1024 ** 3;

test('macOS: free memory, pressure level, vm_stat when memory_pressure is missing, swap', () => {
  assert.equal(parseMemoryPressure(fixture('darwin-memory_pressure.txt')), 0.66);
  assert.equal(parseMemoryPressure('nothing'), null);
  assert.deepEqual(['1\n', '2', '4', '9', ''].map(parsePressureLevel), ['normal', 'warn', 'critical', null, null]);
  assert.equal(parseVmStat(fixture('darwin-vm_stat.txt')), 16384 * (4199 + 674902 + 414 + 5449));
  assert.equal(parseVmStat('no page size'), null);
  assert.deepEqual(parseSwapUsage(fixture('darwin-swapusage.txt')), { total: 4096 * 1024 ** 2, used: 2360.94 * 1024 ** 2 });
  assert.equal(parseSwapUsage('vm.swapusage: total = 0.00M  used = 0.00M').total, 0);
  assert.equal(parseSwapUsage('odd'), null);
});

test('Linux: MemAvailable, swap and pressure of /proc', () => {
  assert.deepEqual(parseMeminfo(fixture('linux-meminfo.txt')), {
    ram: { total: 65777540 * 1024, available: 41234560 * 1024 },
    swap: { total: 8388604 * 1024, used: (8388604 - 6291452) * 1024 },
  });
  assert.deepEqual(parseMeminfo('MemTotal: 10 kB\n'), { ram: null, swap: null }); // an old kernel without MemAvailable
  assert.equal(parsePsi(fixture('linux-psi.txt')), 'warn');
  assert.deepEqual(['some avg10=0.00 avg60=0', 'some avg10=25.5 avg60=1', 'junk'].map(parsePsi), ['normal', 'critical', null]);
});

test('processes are counted, never kept: Claude Code, and tests', () => {
  assert.deepEqual(countProcesses(fixture('ps.txt')), { claude: 3, tests: 4 });
  assert.deepEqual(countProcesses(''), { claude: 0, tests: 0 });
});

test('processor use between two readings', () => {
  const cpu = (user, idle) => ({ times: { user, nice: 0, sys: 0, irq: 0, idle } });
  const before = cpuTimes([cpu(100, 900), cpu(0, 1000)]);
  const after = cpuTimes([cpu(400, 1000), cpu(100, 1300)]);
  assert.equal(cpuUse(before, after), 400 / 800);
  assert.equal(cpuUse(null, after), null);
  assert.equal(cpuUse(before, before), null);
  assert.equal(cpuUse(before, after.slice(1)), null);
  assert.deepEqual(diskOf({ blocks: 100, bsize: 4096, bavail: 25 }), { total: 409600, available: 102400 });
});

/** A machine made of fixtures. */
function system(platform, { runs = {}, files = {} } = {}) {
  let tick = 0;
  return {
    platform,
    os: {
      hostname: () => 'forge', release: () => '6.8.0', availableParallelism: () => 16, loadavg: () => [12.5, 10, 8], totalmem: () => 64 * GB, freemem: () => 2 * GB, uptime: () => 3600,
      cpus: () => Array.from({ length: 2 }, () => ({ times: { user: (tick += 50), nice: 0, sys: 0, irq: 0, idle: tick } })),
    },
    run: async (file, args) => runs[[file, ...args].join(' ')] ?? null,
    read: async (path) => files[path] ?? null,
    statfs: async () => ({ blocks: 1000, bsize: 1_000_000, bavail: 380 }),
  };
}

test('a reading of Linux, from its files', async () => {
  const linux = system('linux', { files: { '/proc/meminfo': fixture('linux-meminfo.txt'), '/proc/pressure/memory': fixture('linux-psi.txt') }, runs: { 'ps -A -o args=': fixture('ps.txt') } });
  const { metrics, times } = await measure({ root: '/srv', wait: 1, now: () => 42, system: linux });
  assert.equal(times.length, 2);
  assert.deepEqual(readMetrics(metrics), {
    hostname: 'forge', os: 'Linux 6.8.0', cores: 16, load: [12.5, 10, 8], cpu: metrics.cpu,
    ram: { total: 65777540 * 1024, available: 41234560 * 1024, pressure: 'warn' },
    swap: { total: 8388604 * 1024, used: 2097152 * 1024 }, disk: { total: 1e9, available: 3.8e8 },
    processes: { claude: 3, tests: 4 }, uptime: 3600, readAt: 42,
  });
  assert.ok(metrics.cpu > 0 && metrics.cpu <= 1);
});

test('a reading of macOS, from its programs; what is missing stays unknown', async () => {
  const runs = {
    'memory_pressure -Q': fixture('darwin-memory_pressure.txt'),
    'sysctl -n kern.memorystatus_vm_pressure_level': '2\n',
    'sysctl vm.swapusage': fixture('darwin-swapusage.txt'),
  };
  const { metrics } = await measure({ root: '/', wait: 1, system: system('darwin', { runs }) });
  assert.deepEqual(metrics.ram, { total: 64 * GB, available: Math.round(0.66 * 64 * GB), pressure: 'warn' });
  assert.equal(metrics.os, 'macOS 6.8.0');
  assert.equal(metrics.processes, null); // ps did not answer
  const viaVmStat = await measure({ root: '/', wait: 1, system: system('darwin', { runs: { 'vm_stat': fixture('darwin-vm_stat.txt') } }) });
  assert.equal(viaVmStat.metrics.ram.available, 16384 * (4199 + 674902 + 414 + 5449));
  assert.equal(viaVmStat.metrics.ram.pressure, null);
  const bare = await measure({ root: '/', wait: 1, system: system('darwin') });
  assert.deepEqual(bare.metrics.ram, { total: 64 * GB, available: 2 * GB, pressure: null }); // the free memory of node
});

test('the processor times of the last reading spare the wait', async () => {
  const sys = system('linux');
  const first = await measure({ root: '/', wait: 1, system: sys });
  const began = performance.now();
  const second = await measure({ root: '/', before: first.times, wait: 5000, system: sys });
  assert.ok(performance.now() - began < 1000);
  assert.ok(second.metrics.cpu !== null);
});

test('this machine, for real: every field has its type', async () => {
  const { metrics } = await measure({ root: import.meta.dirname, wait: 50 });
  const read = readMetrics(metrics);
  for (const key of ['hostname', 'cores', 'load', 'ram', 'disk', 'uptime', 'readAt']) assert.notEqual(read[key], null, key);
  assert.ok(read.ram.available <= read.ram.total);
});
