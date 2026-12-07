// `runline work sync` (task 3.3) behind the forced command of a machine's key. A fake sshd
// does what sshd does with a `command=` key: whatever the holder of the key asks to run, it
// runs the forced command, the asked one only in SSH_ORIGINAL_COMMAND, which sync never reads.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { COMMANDS } from '../../src/work/cli.js';
import { STATE_FILE } from '../../src/work/coordinator.js';
import { openState } from '../../src/work/state.js';
import { PROTOCOL, encode } from '../../src/work/core/protocol.js';
import { REPORT as V1_REPORT } from './fakes/messages.js';

/** A report of a machine of this version: the fake's, from before protocol 2, with its version moved. */
const REPORT = { ...V1_REPORT, v: PROTOCOL };
import { sshd } from './fakes/sshd.js';

const DOC = readFileSync(join(import.meta.dirname, '../../docs/work.md'), 'utf8');
const KEY_LINE = DOC.split('\n').find((line) => line.startsWith('command="runline work sync'));


const fleetRoot = () => {
  const root = mkdtempSync(join(tmpdir(), 'runline-sync-'));
  mkdirSync(join(root, '.runline'));
  return root;
};

test('the key line of the docs lets only sync run, whatever its holder asks', async () => {
  assert.ok(KEY_LINE, 'docs/work.md shows the authorized_keys line');
  const root = fleetRoot();
  for (const asked of ['runline work coordinator', 'sh -c "cat ~/.ssh/id_ed25519"', 'runline work ctl drain --machine alpha', '']) {
    const { code, out, options } = await sshd(KEY_LINE, asked, `${encode(REPORT)}\n`, root);
    assert.equal(code, 0, out);
    assert.equal(JSON.parse(out).kind, 'orders', asked);
    for (const no of ['no-port-forwarding', 'no-X11-forwarding', 'no-agent-forwarding', 'no-pty']) assert.ok(options.includes(no), no);
  }
  const state = openState(join(root, STATE_FILE));
  assert.deepEqual(state.list('inbox').map((r) => [r.machine, r.at]), [['beta', 2_000], ['beta', 2_000], ['beta', 2_000], ['beta', 2_000]]);
  state.close();
});

test('through the key of beta, a report of alpha, a second line or a line too long is refused and kept nowhere', async () => {
  const root = fleetRoot();
  const lines = [`${encode({ ...REPORT, machine: 'alpha' })}\n`, `${encode(REPORT)}`.replace('"v":2', '"v":3'), `${'x'.repeat(4 * 1024 * 1024 + 2)}\n`];
  for (const line of lines) {
    const { code, out } = await sshd(KEY_LINE, 'runline work sync --machine alpha', line, root);
    assert.equal(code, 1);
    assert.equal(JSON.parse(out).kind, 'refused');
  }
  const state = openState(join(root, STATE_FILE));
  assert.deepEqual(state.list('inbox'), []);
  state.close();
});

test('2.2: a report of protocol 1 on the wire is refused, naming the version and the machine to update, kept nowhere and given no work', async () => {
  const root = fleetRoot();
  const { code, out } = await sshd(KEY_LINE, 'runline work sync --machine beta', `${encode(V1_REPORT)}\n`, root);
  assert.equal(code, 1);
  assert.deepEqual(JSON.parse(out), { v: PROTOCOL, kind: 'refused', why: 'this coordinator speaks v2: update runline on beta' });
  const state = openState(join(root, STATE_FILE));
  assert.deepEqual([state.list('inbox'), state.get('orders', 'beta')], [[], null]);
  state.close();
});

test('sync without a machine from its forced command is refused before reading anything', async () => {
  const out = [];
  const code = await COMMANDS.sync.run([], { print: (t) => out.push(t), complain: (t) => out.push(t), cwd: fleetRoot(), stdin: Readable.from([encode(REPORT)]) });
  assert.equal(code, 2);
  assert.match(out.join(''), /--machine/);
});

// ---------------------------------------------------------------- react at once

const syncOnce = async (root, line, more = {}) => {
  const out = [];
  const code = await COMMANDS.sync.run(['--machine', 'beta'], {
    print: (t) => out.push(t), complain: (t) => out.push(t), cwd: root, stdin: Readable.from([`${line}\n`]), now: () => 2_000, ...more,
  });
  return { code, answer: JSON.parse(out.join('')) };
};

test('a line that ends an attempt rings the coordinator, and the answer carries the orders the loop decided from it', async (t) => {
  const { listenWake } = await import('../../src/work/wake.js');
  const root = fleetRoot();
  const state = openState(join(root, STATE_FILE));
  t.after(() => state.close());
  const id = 'atlas/billing/2.2/a1';
  state.put('attempts', { id, item: 'atlas/billing/2.2', n: 1, kind: 'work', machine: 'beta', life: { state: 'running', startedAt: 900, head: null } });
  state.put('orders', { machine: 'beta', line: encode({ v: 1, kind: 'orders', machine: 'beta', at: 1, run: [], stop: [], ack: { attempts: [], usage: 0, logs: [] }, drain: null }) });
  const review = { v: 1, kind: 'orders', machine: 'beta', at: 2, run: [], stop: [], ack: { attempts: [id], usage: 0, logs: [] }, drain: null };
  let rings = 0;
  // the loop, as the coordinator runs it: a ring brings a tick that applies the line and writes the orders
  const listener = await listenWake(join(root, '.runline/wake.sock'), () => {
    rings += 1;
    setTimeout(() => {
      const [row] = state.since('inbox', 0).slice(-1);
      state.transaction(() => {
        state.put('meta', { name: 'inbox', seq: row.seq });
        state.put('orders', { machine: 'beta', line: encode(review) });
        state.put('meta', { name: 'decided', inbox: row.seq });
      });
    }, 50);
  });
  t.after(() => listener.close());
  const done = { ...REPORT, attempts: [{ id, state: 'done', endedAt: 1_500, head: 'a'.repeat(40) }], usage: [], logs: [] };
  const got = await syncOnce(root, encode(done));
  assert.equal(rings, 1);
  assert.deepEqual(got.answer.ack.attempts, [id], 'the answer is the one decided after the line, not the one before');

  const again = await syncOnce(root, encode({ ...done, attempts: [{ id, state: 'running', startedAt: 900, head: null }] }));
  assert.equal(again.code, 0);
  assert.equal(rings, 1, 'a line that changes nothing the state holds rings nothing');
});

test('with no coordinator listening, or one that does not decide in time, sync answers the last orders without waiting long', async (t) => {
  const { listenWake } = await import('../../src/work/wake.js');
  const root = fleetRoot();
  const line = encode({ ...REPORT, usage: [], logs: [] });
  const started = Date.now();
  assert.equal((await syncOnce(root, line)).answer.kind, 'orders');
  assert.ok(Date.now() - started < 1_000, 'nobody listens: no wait');
  const listener = await listenWake(join(root, '.runline/wake.sock'), () => {});
  t.after(() => listener.close());
  const held = Date.now();
  assert.equal((await syncOnce(root, line, { holdMs: 300 })).answer.kind, 'orders');
  assert.ok(Date.now() - held >= 300 && Date.now() - held < 2_000, `held ${Date.now() - held} ms`);
});

test('a reading sent with a report is left for the page beside the state, and kept out of the inbox', async (t) => {
  const root = fleetRoot();
  const reading = { schema: 1, kind: 'machine', now: 1_900, metrics: { cores: 4 }, snapshots: [{ schema: 1, source: { id: 'git', label: 'Git', status: 'ok', readAt: 1_900 } }] };
  const { packReading } = await import('../../src/hosts/self.js');
  const got = await syncOnce(root, encode({ ...REPORT, attempts: [], usage: [], logs: [], reading: packReading(reading, 1_000_000) }));
  assert.equal(got.code, 0);
  const { readingPath } = await import('../../src/work/sync.js');
  assert.deepEqual(JSON.parse(readFileSync(readingPath(root, 'beta'), 'utf8')), reading);
  const state = openState(join(root, STATE_FILE));
  t.after(() => state.close());
  const [row] = state.since('inbox', 0);
  assert.equal('reading' in JSON.parse(row.line), false);
});
