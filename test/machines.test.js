import test from 'node:test';
import assert from 'node:assert/strict';
import { LIMITS, headroom, machineLook, nextMachine, readMetrics, sampleOf } from '../src/core/machines.js';

const GB = 1e9;
/** A machine with `cores`, a load of the last minute and the RAM available, in GB of `ram`. */
const metrics = ({ cores = 10, load = 1, ram = 32, free = 20, disk = 0.5, pressure = 'normal' } = {}) => readMetrics({
  hostname: 'h', os: 'Linux', cores, load: [load, load, load], cpu: 0.2,
  ram: { total: ram * GB, available: free * GB, pressure }, disk: { total: 1000, available: 1000 * disk }, readAt: 1,
});
const look = (more) => machineLook({ reachable: true, metrics: metrics(more) }).look;

test('the limits are the ones of the docs', () => {
  assert.deepEqual(LIMITS, {
    saturated: { loadPerCore: 1.5, ramFree: 0.10, diskFree: 0.05, pressure: 'critical' },
    busy: { loadPerCore: 0.8, ramFree: 0.25, diskFree: 0.10, pressure: 'warn' },
  });
});

test('load by core: ok up to 0.8, busy above, saturated above 1.5', () => {
  assert.equal(look({ load: 8 }), 'ok');
  assert.equal(look({ load: 8.1 }), 'busy');
  assert.equal(look({ load: 15 }), 'busy');
  assert.equal(look({ load: 15.1 }), 'saturated');
});

test('RAM available: ok from 25 %, busy under, saturated under 10 %', () => {
  assert.equal(look({ free: 8 }), 'ok');
  assert.equal(look({ free: 7.9 }), 'busy');
  assert.equal(look({ free: 3.2 }), 'busy');
  assert.equal(look({ free: 3.1 }), 'saturated');
});

test('memory pressure and disk count too; the reason names each limit passed', () => {
  assert.equal(look({ pressure: 'warn' }), 'busy');
  assert.equal(look({ pressure: 'critical' }), 'saturated');
  assert.equal(look({ disk: 0.09 }), 'busy');
  assert.equal(look({ disk: 0.04 }), 'saturated');
  assert.deepEqual(machineLook({ reachable: true, metrics: metrics({ load: 16, free: 2 }) }), { look: 'saturated', why: 'Load 16 for 10 cores, 6 % of the RAM available.' });
  assert.deepEqual(machineLook({ reachable: true, metrics: metrics({ load: 9.5 }) }), { look: 'busy', why: 'Load 9.5 for 10 cores.' });
  assert.deepEqual(machineLook({ reachable: true, metrics: metrics() }), { look: 'ok', why: 'Below every limit.' });
});

test('a machine that does not answer is unreachable, whatever it said before; one not read yet is reading', () => {
  assert.equal(machineLook({ reachable: false, metrics: metrics() }).look, 'unreachable');
  assert.equal(machineLook({ reachable: true, metrics: null }).look, 'reading');
  assert.equal(look({ load: 8, cores: undefined }), 'ok'); // what is not known passes no limit
});

test('metrics from another machine are checked field by field', () => {
  assert.equal(readMetrics('x'), null);
  const odd = readMetrics({ hostname: 7, cores: -1, load: [1, 2], cpu: 3, ram: { total: 1, available: 2 }, swap: { used: 1, total: 'x' }, disk: null, processes: { claude: 'a' }, uptime: -5, readAt: Infinity, extra: 'x' });
  assert.deepEqual(odd, { hostname: null, os: null, cores: null, load: null, cpu: null, ram: null, swap: null, disk: null, processes: null, uptime: null, readAt: null });
  assert.equal(readMetrics({ ram: { total: 2, available: 1, pressure: 'panic' } }).ram.pressure, null);
  assert.equal(readMetrics({ hostname: 'x'.repeat(500) }).hostname.length, 100);
});

test('headroom: the scarcer of processor and memory, up to saturation', () => {
  assert.equal(headroom(metrics({ load: 0, free: 32 })), 1);
  assert.equal(headroom(metrics({ load: 15, free: 32 })), 0);
  assert.equal(Math.round(headroom(metrics({ load: 7.5, free: 32 })) * 100), 50);
  assert.equal(headroom(null), null);
  assert.deepEqual(sampleOf(metrics({ load: 5, free: 8 })), { readAt: 1, cpu: 0.2, ram: 0.75, load: 0.5 });
});

test('where to send the next task: the most room among machines that answer and are not saturated', () => {
  const mac = { name: 'mac', reachable: true, metrics: metrics({ cores: 12, load: 9, ram: 32, free: 7 }) };
  const forge = { name: 'forge', reachable: true, metrics: metrics({ cores: 16, load: 4, ram: 64, free: 41 }) };
  const vps = { name: 'vps', reachable: false, metrics: metrics({ load: 0, free: 32 }) };
  assert.deepEqual(nextMachine([mac, forge, vps]), { name: 'forge', why: 'forge has the most room: load 4 for 16 cores, 41 GB of RAM available.' });
  assert.equal(nextMachine([mac, vps]).name, 'mac');
  assert.match(nextMachine([mac, vps]).why, /^mac is the only one with room, though it is busy \(22 % of the RAM available\): load 9 for 12 cores/);
  const full = { ...mac, metrics: metrics({ load: 20 }) };
  assert.deepEqual(nextMachine([full, vps]), { name: null, why: 'Every machine that answers is saturated: wait, or free one.' });
  assert.deepEqual(nextMachine([vps]), { name: null, why: 'No machine answers yet.' });
  assert.deepEqual(nextMachine([]), { name: null, why: 'No machine is known.' });
  // Equal room: more free cores, then the name.
  const a = { name: 'b-box', reachable: true, metrics: metrics({ cores: 8, load: 0, free: 32 }) };
  const b = { name: 'a-box', reachable: true, metrics: metrics({ cores: 32, load: 0, free: 32 }) };
  assert.equal(nextMachine([a, b]).name, 'a-box');
  assert.equal(nextMachine([a, { ...b, metrics: metrics({ cores: 8, load: 0, free: 32 }) }]).name, 'a-box');
});

test('an ok machine goes before a busy one, whatever their room; a busy one chosen says why', () => {
  // A has room by load and RAM, but 6 % of its disk free; B is ok.
  const a = { name: 'a', reachable: true, metrics: metrics({ cores: 8, load: 0.5, ram: 16, free: 12, disk: 0.06 }) };
  const b = { name: 'b', reachable: true, metrics: metrics({ cores: 8, load: 4, ram: 16, free: 8, disk: 0.5 }) };
  assert.equal(machineLook(a).look, 'busy');
  assert.equal(machineLook(b).look, 'ok');
  assert.equal(nextMachine([a, b]).name, 'b');
  assert.equal(nextMachine([b, a]).name, 'b');
  const warned = { ...a, metrics: metrics({ cores: 8, load: 0.5, ram: 16, free: 12, pressure: 'warn' }) };
  assert.equal(nextMachine([warned, b]).name, 'b');
  // Only busy machines: the one with the most room, and the reason it is busy.
  assert.deepEqual(nextMachine([a, warned]), {
    name: 'a', why: 'a has the most room, though it is busy (6 % of the disk free): load 0.5 for 8 cores, 12 GB of RAM available.',
  });
  assert.equal(nextMachine([warned]).why, 'a is the only one with room, though it is busy (memory pressure warn): load 0.5 for 8 cores, 12 GB of RAM available.');
});
