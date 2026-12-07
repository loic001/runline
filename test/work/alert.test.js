// Alerts to a person (src/work/alert.js) and where they are raised: the coordinator and the machine.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createAlerts } from '../../src/work/alert.js';
import { SILENT_ALERT_MS, createMachine } from '../../src/work/machine.js';

const settle = () => new Promise((resolve) => setImmediate(resolve));

test('a problem is sent when it starts, again only after 6 hours, and its end once, only if it was sent', async () => {
  let t = 0;
  const sent = [];
  const alerts = createAlerts({ now: () => t, send: async (title) => sent.push(title) });
  alerts.good('a', 'a is fine', '');
  alerts.bad('a', 'a is down', '');
  t += 60_000;
  alerts.bad('a', 'a is down', '');
  t += 6 * 60 * 60_000;
  alerts.bad('a', 'a is down', '');
  alerts.good('a', 'a is back', '');
  alerts.good('a', 'a is back', '');
  await settle();
  assert.deepEqual(sent, ['a is down', 'a is down', 'a is back']);
});

test('without a URL nothing is sent, and a post that fails is said, never thrown', async () => {
  createAlerts({ url: undefined }).bad('a', 't', 'x');
  const said = [];
  createAlerts({ send: async () => { throw new Error('503 down'); }, say: (line) => said.push(line) }).bad('a', 't', 'x');
  await settle();
  await settle();
  assert.deepEqual(said, ['the alert could not be sent: 503 down']);
});

test('a machine that cannot reach the coordinator for 5 minutes alerts once, and says when it reaches it again', async () => {
  let t = 0;
  let up = false;
  const sent = [];
  const machine = createMachine({
    clock: { now: () => t, sleep: async () => {} }, machine: 'beta', measure: async () => null,
    transport: { exchange: async () => { if (!up) throw new Error('ssh: timeout'); return JSON.stringify({ v: 2, kind: 'orders', machine: 'beta', at: t, run: [], stop: [], ack: { attempts: [], usage: 0, logs: [] }, drain: null }); } },
    runner: { report: () => [], usage: () => [], logs: () => [], forget: () => {}, running: () => [], stop: () => {}, start: () => {} },
    alerts: createAlerts({ now: () => t, send: async (title) => sent.push(title) }),
  });
  await machine.step();
  t += SILENT_ALERT_MS - 1;
  await machine.step();
  t += 1;
  await machine.step();
  await machine.step();
  up = true;
  await machine.step();
  await settle();
  assert.deepEqual(sent, ['runline: the coordinator does not answer beta', 'runline: the coordinator answers beta again']);
});
