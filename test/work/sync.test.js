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
import { encode } from '../../src/work/core/protocol.js';
import { REPORT } from './fakes/messages.js';

const DOC = readFileSync(join(import.meta.dirname, '../../docs/work-architecture.md'), 'utf8');
const KEY_LINE = DOC.split('\n').find((line) => line.startsWith('command="runline work sync'));

/** What sshd does with a key whose line forces a command. */
async function sshd(keyLine, asked, stdin, root) {
  const [, forced, options] = keyLine.match(/^command="([^"]+)",(\S+) /);
  const words = forced.split(' ');
  assert.deepEqual(words.slice(0, 2), ['runline', 'work']);
  const out = [];
  const code = await COMMANDS[words[2]].run(words.slice(3), {
    print: (text) => out.push(text), complain: (text) => out.push(text), cwd: root, hostname: 'alpha',
    stdin: Readable.from([stdin]), env: { SSH_ORIGINAL_COMMAND: asked }, now: () => 2_000,
  });
  return { code, out: out.join(''), options: options.split(',') };
}

const fleetRoot = () => {
  const root = mkdtempSync(join(tmpdir(), 'runline-sync-'));
  mkdirSync(join(root, '.runline'));
  return root;
};

test('the key line of the docs lets only sync run, whatever its holder asks', async () => {
  assert.ok(KEY_LINE, 'docs/work-architecture.md shows the authorized_keys line');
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
  const lines = [`${encode({ ...REPORT, machine: 'alpha' })}\n`, `${encode(REPORT)}`.replace('"v":1', '"v":2'), `${'x'.repeat(4 * 1024 * 1024 + 2)}\n`];
  for (const line of lines) {
    const { code, out } = await sshd(KEY_LINE, 'runline work sync --machine alpha', line, root);
    assert.equal(code, 1);
    assert.equal(JSON.parse(out).kind, 'refused');
  }
  const state = openState(join(root, STATE_FILE));
  assert.deepEqual(state.list('inbox'), []);
  state.close();
});

test('sync without a machine from its forced command is refused before reading anything', async () => {
  const out = [];
  const code = await COMMANDS.sync.run([], { print: (t) => out.push(t), complain: (t) => out.push(t), cwd: fleetRoot(), stdin: Readable.from([encode(REPORT)]) });
  assert.equal(code, 2);
  assert.match(out.join(''), /--machine/);
});
