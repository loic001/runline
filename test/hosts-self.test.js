// What a machine sends of itself with its sync (src/hosts/self.js): packed, capped, and lean when too long.
import test from 'node:test';
import assert from 'node:assert/strict';
import { packReading, unpackReading } from '../src/hosts/self.js';

const snapshot = (n) => ({
  schema: 1, source: { id: 'openspec', label: 'OpenSpec', status: 'ok', readAt: 1 },
  agents: [{ id: 'openspec:a', label: 'only here' }],
  tasks: Array.from({ length: n }, (_, i) => ({ id: `openspec:t${i}`, planId: 'openspec:p', title: `task ${i} ${(i * 7919) % 104729}`, done: false })),
});
const reading = (n) => ({ schema: 1, kind: 'machine', now: 1, metrics: { cores: 2 }, snapshots: [snapshot(n)] });

test('a reading is gzipped whole when it fits, capped at 1000 entries a kind as the page caps it', () => {
  const back = JSON.parse(unpackReading(packReading(reading(1500), 10_000_000)));
  assert.deepEqual([back.kind, back.snapshots[0].tasks.length, back.snapshots[0].source.skipped], ['machine', 1000, 500]);
});

test('too long whole, it goes without plans and tasks, which the coordinator reads itself; its agents stay', () => {
  const whole = packReading(reading(1000), 10_000_000).gz.length;
  const packed = packReading(reading(1000), whole - 1);
  const back = JSON.parse(unpackReading(packed));
  assert.deepEqual([back.snapshots[0].tasks, back.snapshots[0].agents.length], [undefined, 1]);
  assert.equal(packReading(reading(1000), 10), null, 'nothing when even that is too long');
});

test('an unpacked reading is refused above its limit', () => {
  assert.throws(() => unpackReading(packReading(reading(100), 10_000_000), 1000));
});
