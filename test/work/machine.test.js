// The machine agent (task 3.3): it reports, then makes its runner match the orders. Fakes:
// the runner (fakes/runner.js) and the ssh (fakes/ssh.js) to an in-memory coordinator.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMachine, onBattery } from '../../src/work/machine.js';
import { encode, parseReport } from '../../src/work/core/protocol.js';
import { fakeClock } from './fakes/clock.js';
import { fakeRunner } from './fakes/runner.js';
import { fakeTransport } from './fakes/ssh.js';
import { ORDERS } from './fakes/messages.js';

const METRICS = { cores: 8, load: [1, 1, 1] };
const ordersWith = (more) => encode({ ...ORDERS, stop: [], ack: { attempts: [], usage: 0, logs: [] }, ...more });

function setup(answer) {
  const clock = fakeClock();
  const runner = fakeRunner(clock);
  const coordinator = { answer, seen: [] };
  const transport = fakeTransport('beta', (machine, line) => {
    coordinator.seen.push(parseReport(line, machine));
    return coordinator.answer;
  });
  const agent = createMachine({ clock, machine: 'beta', transport, runner, measure: async () => METRICS, folder: '/unused', away: async () => null });
  return { clock, runner, coordinator, transport, agent };
}

test('a step reports what runs and starts what the orders name, once', async () => {
  const { runner, coordinator, agent } = setup(ordersWith({}));
  await agent.step();
  await agent.step();
  assert.deepEqual(runner.running(), ['atlas/billing/2.2/a1']);
  const [first, second] = coordinator.seen;
  assert.equal(first.ok, true, first.why);
  assert.deepEqual([first.report.metrics, first.report.attempts], [METRICS, []]);
  assert.deepEqual(second.report.attempts.map((a) => [a.id, a.state]), [['atlas/billing/2.2/a1', 'running']]);
});

test('an attempt the orders no longer name is stopped with the reason given, and forgotten once acked', async () => {
  const { runner, coordinator, agent } = setup(ordersWith({}));
  await agent.step();
  coordinator.answer = ordersWith({ run: [], stop: [{ attempt: 'atlas/billing/2.2/a1', why: 'lost' }] });
  await agent.step();
  assert.deepEqual(runner.report().map((a) => [a.state, a.why]), [['requeued', 'lost']]);
  coordinator.answer = ordersWith({ run: [], ack: { attempts: ['atlas/billing/2.2/a1'], usage: 0, logs: [] } });
  await agent.step();
  assert.deepEqual(runner.report(), []);
  coordinator.answer = ordersWith({});
  await agent.step();
  assert.deepEqual(runner.running(), [], 'an attempt started once is never started again');
});

test('a coordinator out of reach, or a refusal, changes nothing on the machine', async () => {
  const { runner, coordinator, transport, agent } = setup(ordersWith({}));
  await agent.step();
  transport.cut();
  assert.deepEqual(await agent.step().then((r) => r.reached), false);
  transport.mend();
  coordinator.answer = '{"v":1,"kind":"refused","why":"the state is locked"}';
  assert.match((await agent.step()).why, /refused: the state is locked/);
  assert.deepEqual(runner.running(), ['atlas/billing/2.2/a1']);
});

test('the loop syncs every few seconds until it is stopped', async () => {
  const { clock, coordinator, agent } = setup(ordersWith({}));
  const controller = new AbortController();
  const running = agent.run(controller.signal);
  await new Promise((resolve) => setImmediate(resolve));
  await clock.advance(5_000);
  await clock.advance(5_000);
  controller.abort();
  await running;
  assert.equal(coordinator.seen.length, 3);
});

test('on a Mac on battery the machine says so, and on power it says nothing', async () => {
  const pmset = (text) => async () => text;
  assert.equal(await onBattery({ platform: 'darwin', run: pmset("Now drawing from 'Battery Power'\n") }), 'on battery');
  assert.equal(await onBattery({ platform: 'darwin', run: pmset("Now drawing from 'AC Power'\n") }), null);
  const files = { '/sys/class/power_supply/AC/type': 'Mains\n', '/sys/class/power_supply/AC/online': '0\n' };
  assert.equal(await onBattery({ platform: 'linux', list: async () => ['AC'], read: async (path) => files[path] }), 'on battery');
});

test('the loop syncs at once when its wake rings (an attempt ended), and every few seconds otherwise', async () => {
  const { createWake } = await import('../../src/work/wake.js');
  const clock = fakeClock();
  const runner = fakeRunner(clock);
  const seen = [];
  const transport = fakeTransport('beta', (machine, line) => {
    seen.push(parseReport(line, machine));
    return ordersWith({});
  });
  const wake = createWake(clock);
  const agent = createMachine({ clock, machine: 'beta', transport, runner, measure: async () => METRICS, folder: '/unused', away: async () => null, wake });
  const controller = new AbortController();
  const running = agent.run(controller.signal);
  const settle = async () => {
    for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setImmediate(resolve));
  };
  await settle();
  assert.equal(seen.length, 1);
  wake.ring('attempt');
  await settle();
  assert.equal(seen.length, 2, 'no clock moved');
  await clock.advance(5_000);
  await settle();
  assert.equal(seen.length, 3);
  controller.abort();
  await running;
});

test('a machine leaving for a newer runline reports itself away, keeps syncing while an attempt runs, and ends once none does', async () => {
  const { clock, runner, coordinator, transport } = setup(ordersWith({}));
  let leaving = false;
  const agent = createMachine({ clock, machine: 'beta', transport, runner, measure: async () => METRICS, folder: '/unused', away: async () => null, leaving: () => leaving });
  await agent.step();
  assert.deepEqual([coordinator.seen[0].report.away, runner.running()], [null, ['atlas/billing/2.2/a1']]);
  leaving = true;
  let ended = false;
  const running = agent.run(new AbortController().signal).then(() => { ended = true; });
  const settle = async () => {
    for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setImmediate(resolve));
  };
  await settle();
  await clock.advance(5_000);
  await settle();
  assert.equal(ended, false, 'an attempt still runs');
  assert.deepEqual(coordinator.seen.slice(1).map((s) => s.report.away), ['restarting into a newer runline', 'restarting into a newer runline']);
  runner.finish('atlas/billing/2.2/a1', { state: 'done', endedAt: clock.now(), head: 'd'.repeat(40) });
  await clock.advance(5_000);
  await settle();
  await running;
  assert.equal(ended, true);
  assert.equal(coordinator.seen.at(-1).report.attempts[0].state, 'done', 'the end of the attempt is reported before it leaves');
});

test('a reading of the machine goes with the next sync that reaches the coordinator, once', async () => {
  const clock = fakeClock();
  const orders = encode({ ...ORDERS, run: [], stop: [], ack: { attempts: [], usage: 0, logs: [] } });
  const transport = fakeTransport('beta', () => orders);
  let reading = null;
  const machine = createMachine({ clock, machine: 'beta', transport, runner: fakeRunner(clock), measure: async () => null, reading: () => reading });
  const sentReading = () => JSON.parse(transport.sent.at(-1)).reading;
  await machine.step();
  assert.equal(sentReading(), undefined, 'nothing read yet');
  reading = { schema: 1, kind: 'machine', now: 1, metrics: {}, snapshots: [] };
  transport.cut();
  await machine.step();
  transport.mend();
  await machine.step();
  assert.deepEqual(sentReading(), reading, 'sent once it reaches the coordinator');
  await machine.step();
  assert.equal(sentReading(), undefined, 'not sent twice');
  assert.equal(parseReport(transport.sent[0], 'beta').report.reading, undefined, 'a report without one reads as none');
});
