// `runline work sync --machine <name>` (part B, task 3.3): the forced command of a machine's key
// on the coordinator. One Report line in on stdin, one Orders line out on stdout, then exit.
// It decides nothing: it appends the report to the inbox and answers with the last orders the
// coordinator wrote for that machine, so the loop stays the only writer of decisions.
//
// The authorized_keys line it is meant for (docs/work.md will show it):
//   command="runline work sync --machine beta",no-port-forwarding,no-X11-forwarding,no-agent-forwarding,no-pty ssh-ed25519 AAAA... beta
// Whatever command the key's holder asks for, sshd runs this one; the asked command is never read.
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { MAX_LINE, PROTOCOL, encode, parseReport, refusal } from './core/protocol.js';
import { WAKE_FILE, ringAt } from './wake.js';

const NAME = /^[a-z0-9](?:[a-z0-9]|-(?!-)){0,15}$/;
/** How long sync waits, at most, for the loop to decide from a line that changed something. */
export const HOLD_MS = 3_000;
const LOOK_MS = 20;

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
  return receive(state, machine, line, now).answer;
}

/**
 * handleSync, and what runSync needs to wait for the loop: the seq of the inbox row, and whether
 * the line tells the loop something its state does not hold yet (an attempt that started, ended,
 * or that it does not know), so the loop is rung and the answer waits for its decision.
 * @returns {{ answer: string, seq: number | null, news: boolean }}
 */
export function receive(state, machine, line, now) {
  const got = parseReport(line, machine);
  if (!got.ok) return { answer: refusal(got.why), seq: null, news: false, reading: null };
  const news = got.report.attempts.some((said) => state.get('attempts', said.id)?.life.state !== said.state);
  // the reading is for the page, not for the loop: kept apart, so the inbox stays small
  const reading = got.report.reading ?? null;
  const kept = reading ? JSON.stringify({ ...JSON.parse(line), reading: undefined }) : line;
  const seq = state.append('inbox', { machine, at: now, line: kept });
  return { answer: lastOrders(state, machine, now), seq, news, reading };
}

/** Where sync leaves the last reading of each machine, for the page of the coordinator's folder. */
export const readingPath = (root, machine) => join(root, '.runline', 'machines', `${machine}.json`);

async function keepReading(root, machine, reading) {
  const path = readingPath(root, machine);
  await mkdir(dirname(path), { recursive: true });
  const { unpackReading } = await import('../hosts/self.js');
  await writeFile(`${path}.${process.pid}.part`, unpackReading(reading), { mode: 0o600 });
  await rename(`${path}.${process.pid}.part`, path);
}

function lastOrders(state, machine, now) {
  const stored = state.get('orders', machine);
  if (stored) return stored.line;
  // A coordinator that has not read this machine yet, after a lost state, may still adopt what it
  // runs: empty orders would stop it all. The report is kept; the attempts go on.
  if (state.get('meta', 'startedAt')) return refusal('the coordinator has not read this machine yet: its attempts go on');
  return encode({ v: PROTOCOL, kind: 'orders', machine, at: now, run: [], stop: [], ack: { attempts: [], usage: 0, logs: [] }, drain: null });
}

/**
 * The orders once the loop has decided from inbox row `seq` (meta `decided`, written with the
 * orders of a tick), or null after `holdMs`. Sync still decides nothing: it reads what the loop wrote.
 */
async function decidedAfter(state, machine, seq, holdMs, now) {
  const end = Date.now() + holdMs;
  while (Date.now() < end) {
    if ((state.get('meta', 'decided')?.inbox ?? 0) >= seq) return lastOrders(state, machine, now);
    await wait(LOOK_MS);
  }
  return null;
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

/**
 * Why a line of an older version than PROTOCOL is refused on the wire, or null. The state still
 * reads a v1 row kept across an upgrade (READS); a machine that speaks v1 now runs an order it
 * cannot read whole, so it is told to update and given no work (2.2).
 * @param {string} line
 * @param {string} machine
 * @returns {string | null}
 */
export function olderThanThis(line, machine) {
  let v;
  try {
    v = JSON.parse(line)?.v;
  } catch {
    return null; // not JSON: receive refuses it, with its own words
  }
  // a later version is an older coordinator: receive says the version it does not know
  return Number.isInteger(v) && v < PROTOCOL ? `this coordinator speaks v${PROTOCOL}: update runline on ${machine}` : null;
}

/** Reads one line on stdin, writes one on stdout. Gives the exit code: 0 orders, 1 refused, 2 misused. */
export async function runSync(args, io) {
  const { print, complain, cwd = process.cwd(), stdin = process.stdin, now = Date.now, holdMs = HOLD_MS } = io;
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
  const old = olderThanThis(line, machine);
  if (old) {
    await print(`${refusal(old)}\n`);
    return 1;
  }
  const { STATE_FILE, openState } = await import('./state.js');
  const state = openState(join(root, STATE_FILE));
  let answer;
  try {
    const got = receive(state, machine, line, now());
    answer = got.answer;
    if (got.reading) await keepReading(root, machine, got.reading).catch(() => {});
    // a line the loop waits for: ring it, and answer with what it decides from the line, so the
    // machine starts the next run now rather than at its next sync
    if (got.news && JSON.parse(answer).kind === 'orders' && (await ringAt(join(root, WAKE_FILE)))) {
      answer = (await decidedAfter(state, machine, got.seq, holdMs, now())) ?? answer;
    }
  } finally {
    state.close();
  }
  await print(`${answer}\n`);
  return JSON.parse(answer).kind === 'orders' ? 0 : 1;
}
