// What sshd does with a key whose authorized_keys line forces a command: whatever the holder of
// the key asks to run, it runs the forced command, the asked one only in SSH_ORIGINAL_COMMAND.
// Used by the sync tests (a machine's key) and the ctl tests (a person's key).
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { COMMANDS } from '../../../src/work/cli.js';

/**
 * @param {string} keyLine   a line of authorized_keys, `command="runline work ..."`
 * @param {string} asked     what the holder of the key asked to run
 * @param {string} stdin
 * @param {string} root      the folder the forced command runs in
 * @param {object} [io]      more of the command's io, as a state, a clock or a time out
 */
export async function sshd(keyLine, asked, stdin, root, io = {}) {
  const [, forced, options] = keyLine.match(/^command="([^"]+)",(\S+) /);
  const words = forced.split(' ');
  assert.deepEqual(words.slice(0, 2), ['runline', 'work']);
  const out = [];
  const code = await COMMANDS[words[2]].run(words.slice(3), {
    print: (text) => out.push(text), complain: (text) => out.push(text), cwd: root, hostname: 'alpha',
    stdin: Readable.from([stdin]), env: { SSH_ORIGINAL_COMMAND: asked }, now: () => 2_000, ...io,
  });
  return { code, out: out.join(''), options: options.split(',') };
}
