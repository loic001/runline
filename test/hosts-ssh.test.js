import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { readHosts } from '../src/hosts/config.js';
import { EACH, MOST, pull, readAnswer, sshCommand } from '../src/hosts/ssh.js';
import { diff, merge } from '../src/core/index.js';
import { joinMachines } from '../src/hosts/join.js';

const [, FORGE] = readHosts([{ name: 'mac', local: true }, { name: 'forge', ssh: 'ubuntu@10.0.0.11', root: '/home/ubuntu/atlas/app', runline: '/home/ubuntu/runline/bin/runline.js' }], 'x');
const ANSWER = JSON.stringify({ schema: 1, kind: 'machine', now: 5, metrics: { cores: 4 }, snapshots: [{ schema: 1, source: { id: 'git' } }] });

/** A fake spawn: records what it was given, and plays a child. */
function fakeSpawn({ out = '', err = '', code = 0, hang = false, fail = null } = {}) {
  const calls = [];
  const start = (program, args, options) => {
    calls.push({ program, args, options });
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.killed = null;
    child.kill = (signal) => {
      child.killed = signal;
      setImmediate(() => child.emit('close', null, signal));
    };
    setImmediate(() => {
      if (fail) return child.emit('error', Object.assign(new Error('spawn'), { code: fail }));
      if (out) child.stdout.write(out);
      if (err) child.stderr.write(err);
      if (!hang) setImmediate(() => child.emit('close', code));
    });
    calls.at(-1).child = child;
    return child;
  };
  return { start, calls };
}

test('the ssh command is an argument list, never a shell string', () => {
  assert.deepEqual(sshCommand(FORGE), ['ssh', [
    '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', '--', 'ubuntu@10.0.0.11',
    'node', '/home/ubuntu/runline/bin/runline.js', '--json', '--metrics', '--root', '/home/ubuntu/atlas/app',
  ]]);
  assert.equal(sshCommand({ ...FORGE, node: '/opt/node/bin/node' })[1][6], '/opt/node/bin/node');
});

test('an answer is read, and the child was started without a shell', async () => {
  const fake = fakeSpawn({ out: ANSWER });
  let t = 100;
  const got = await pull(FORGE, { start: fake.start, now: () => (t += 10) });
  assert.deepEqual(got, { metrics: { cores: 4 }, snapshots: [{ schema: 1, source: { id: 'git' } }], sentAt: 110, gotAt: 120 });
  const [{ program, args, options }] = fake.calls;
  assert.deepEqual([program, args], sshCommand(FORGE));
  assert.equal(options.shell, undefined);
  assert.deepEqual(options.stdio, ['ignore', 'pipe', 'pipe']);
});

test('a machine that does not answer in time is cut, and said so', async () => {
  const fake = fakeSpawn({ hang: true });
  await assert.rejects(pull(FORGE, { start: fake.start, timeoutMs: 30 }), { name: 'Error', message: 'no answer after 0 s' });
  assert.equal(fake.calls[0].child.killed, 'SIGKILL');
});

test('each failure has its own words, without secrets', async () => {
  const cases = [
    [{ code: 255, err: 'ssh: connect to host 10.0.0.11 port 22: Operation timed out\n' }, /: ssh failed: ssh: connect to host 100\.99\.78\.76 port 22: Operation timed out$/],
    [{ code: 255 }, /ssh failed: no reason given/],
    [{ code: 2, err: '\nUnknown option --metrics. token=ghp_abcdefghijklmnopqrstuvwxyz0123456789\n' }, /: runline there failed \(exit 2\): Unknown option --metrics\. token=\S*(?<!ghp_abcdefghijklmnopqrstuvwxyz0123456789)$/],
    [{ code: 127, err: 'bash: node: command not found' }, /exit 127\): bash: node: command not found/],
    [{ out: 'Usage: runline' }, /not JSON: is runline there recent enough/],
    [{ out: JSON.stringify({ schema: 2, kind: 'machine', snapshots: [] }) }, /schema 2, not 1/],
    [{ out: JSON.stringify({ schema: 1, agents: [] }) }, /not a reading of a machine/],
    [{ fail: 'ENOENT' }, /ssh is not installed here/],
  ];
  for (const [play, why] of cases) await assert.rejects(pull(FORGE, { start: fakeSpawn(play).start }), why, JSON.stringify(play));
});

test('an answer too long is cut, not kept in memory', async () => {
  const fake = fakeSpawn({ out: 'x'.repeat(5000), hang: true });
  await assert.rejects(pull(FORGE, { start: fake.start, most: 1000 }), /too long/);
  assert.equal(fake.calls[0].child.killed, 'SIGKILL');
});

test('at most 32 snapshots are taken from a machine', () => {
  const many = { schema: 1, kind: 'machine', snapshots: Array.from({ length: 40 }, () => ({})) };
  assert.equal(readAnswer(JSON.stringify(many)).snapshots.length, 32);
});

/** A valid answer of `n` agents, each with an attempt and an event, as a broken machine could send. */
function crowded(n) {
  const agents = [];
  const attempts = [];
  const events = [];
  for (let i = 0; i < n; i += 1) {
    agents.push({ id: `claude:a${i}`, label: `agent ${i}` });
    attempts.push({ id: `claude:a${i}.1`, agentId: `claude:a${i}`, startedAt: 1000 + i, lastSignAt: 2000 + i });
    events.push({ id: `claude:e${i}`, kind: 'commit', title: 'x', at: 1000 + i, agentId: `claude:a${i}` });
  }
  const snapshot = { schema: 1, source: { id: 'claude', label: 'Claude Code', status: 'ok', readAt: 5000, skipped: 3 }, agents, attempts, events };
  return { schema: 1, kind: 'machine', metrics: { cores: 4 }, snapshots: [snapshot, { ...snapshot, source: { ...snapshot.source, id: 'other', skipped: 0 } }] };
}

test('a machine sends at most a few MB: a real answer is far smaller', async () => {
  assert.ok(MOST <= 8 * 1024 * 1024, `MOST is ${MOST}`);
  const fake = fakeSpawn({ out: 'x'.repeat(MOST + 1), hang: true });
  await assert.rejects(pull(FORGE, { start: fake.start }), /too long/);
});

test('each kind of entry is capped for the whole machine, what is dropped is counted', () => {
  const { snapshots } = readAnswer(JSON.stringify(crowded(EACH + 500)));
  const [first, second] = snapshots;
  assert.equal(first.agents.length, EACH);
  assert.equal(first.attempts.length, EACH);
  assert.equal(second.agents.length, 0); // the budget is for the machine, not for each snapshot
  assert.equal(first.source.skipped, 3 + 3 * 500);
  assert.equal(second.source.skipped, 3 * (EACH + 500));
  assert.equal(snapshots.reduce((n, s) => n + s.agents.length + s.attempts.length + s.events.length, 0), 3 * EACH);
  // A snapshot without a source is still cut, and stays unreadable later.
  const odd = readAnswer(JSON.stringify({ schema: 1, kind: 'machine', snapshots: [{ agents: crowded(EACH + 1).snapshots[0].agents }] }));
  assert.equal(odd.snapshots[0].agents.length, EACH);
});

test('32 machines that each send too much publish in a time that grows with them, not with its square', () => {
  const answer = JSON.stringify(crowded(8000));
  assert.ok(answer.length < MOST);
  const now = 10_000;
  // The second publish of `count` machines at the cap, the fastest of three: the page may share the processor.
  const timed = (count) => {
    const remotes = Array.from({ length: count }, (_, i) => ({ name: `vps-${i}`, snapshots: readAnswer(answer).snapshots, reachable: true, error: null }));
    const publish = (older) => {
      const next = merge(joinMachines({ local: { name: 'mac', snapshots: [] }, remotes, now }), { now });
      diff(older, next);
      return next;
    };
    const first = publish(merge([], { now }));
    let best = Infinity;
    for (let run = 0; run < 3; run += 1) {
      const began = performance.now();
      assert.equal(publish(first).agents.length, count * EACH);
      best = Math.min(best, performance.now() - began);
    }
    return best;
  };
  const few = timed(4);
  const all = timed(31);
  // 31 is 7.75 times 4: about 8 times longer when linear, about 30 when every agent scanned every attempt.
  assert.ok(all < few * 16, `4 machines ${Math.round(few)} ms, 31 machines ${Math.round(all)} ms`);
});
