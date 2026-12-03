// `runline work sync --machine <name>` (part B, task 3.3): the forced command of a machine's key
// on the coordinator. One Report line in on stdin, one Orders line out on stdout, then exit.
// It decides nothing: it appends the report to the inbox and answers with the last orders the
// coordinator wrote for that machine, so the loop stays the only writer of decisions.
//
// The authorized_keys line it is meant for (docs/work.md will show it):
//   command="runline work sync --machine beta",no-port-forwarding,no-X11-forwarding,no-agent-forwarding,no-pty ssh-ed25519 AAAA... beta
// Whatever command the key's holder asks for, sshd runs this one; the asked command is never read.
import { join, resolve } from 'node:path';
import { MAX_LINE, PROTOCOL, encode, parseReport, refusal } from './core/protocol.js';

const NAME = /^[a-z0-9](?:[a-z0-9]|-(?!-)){0,15}$/;

/**
 * The whole exchange, without I/O: the machine name comes from the forced command, never from
 * the line. Gives the line to answer: Orders, or a refusal (core/protocol.js `refusal`).
 * Same report twice: same answer, and the inbox holds both, the loop applying them once.
 * @param {import('./core/types.js').State} state
 * @param {string} machine
 * @param {string} line
 * @param {number} now
 * @returns {string}
 */
export function handleSync(state, machine, line, now) {
  const got = parseReport(line, machine);
  if (!got.ok) return refusal(got.why);
  state.append('inbox', { machine, at: now, line });
  const stored = state.get('orders', machine);
  if (stored) return stored.line;
  // A coordinator that has not read this machine yet, after a lost state, may still adopt what it
  // runs: empty orders would stop it all. The report is kept; the attempts go on.
  if (state.get('meta', 'startedAt')) return refusal('the coordinator has not read this machine yet: its attempts go on');
  return encode({ v: PROTOCOL, kind: 'orders', machine, at: now, run: [], stop: [], ack: { attempts: [], usage: 0, logs: [] }, drain: null });
}

/** The first line of a stream, without its newline; at most `most` characters, else null. */
export async function firstLine(stream, most = MAX_LINE) {
  let text = '';
  for await (const chunk of stream) {
    text += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
    const end = text.indexOf('\n');
    if (end >= 0) return end <= most ? text.slice(0, end) : null;
    if (text.length > most) return null;
  }
  return text.length <= most ? text : null;
}

/** Reads one line on stdin, writes one on stdout. Gives the exit code: 0 orders, 1 refused, 2 misused. */
export async function runSync(args, io) {
  const { print, complain, cwd = process.cwd(), stdin = process.stdin, now = Date.now } = io;
  const at = args.indexOf('--machine');
  const machine = at >= 0 ? args[at + 1] : undefined;
  if (!machine || !NAME.test(machine)) {
    await complain('runline work sync needs --machine <name>, given by the forced command of the machine\'s key\n');
    return 2;
  }
  const rootAt = args.indexOf('--root');
  const root = resolve(cwd, rootAt >= 0 && args[rootAt + 1] ? args[rootAt + 1] : '.');
  const line = await firstLine(stdin);
  if (line === null) {
    await print(`${refusal(`not one line of ${MAX_LINE} characters at most`)}\n`);
    return 1;
  }
  const { openState } = await import('./state.js');
  const { STATE_FILE } = await import('./coordinator.js');
  const state = openState(join(root, STATE_FILE));
  let answer;
  try {
    answer = handleSync(state, machine, line, now());
  } finally {
    state.close();
  }
  await print(`${answer}\n`);
  return JSON.parse(answer).kind === 'orders' ? 0 : 1;
}
