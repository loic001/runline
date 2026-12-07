// The machine agent (part B, task 3.3): on each machine, every few seconds, measures itself,
// asks the runner (part C) what its attempts did, sends one Report over ssh to the
// coordinator's forced command, and makes its attempts match the Orders it gets back.
// What it ran is kept by the runner in its own folder, one file an attempt, so a restart
// starts nothing twice. It listens on no port: it only ever calls out.
import { spawn } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import { homedir, hostname as osHostname } from 'node:os';
import { join, resolve } from 'node:path';
import { FLEET_FILE, nameOf, readFleet } from '../hosts/config.js';
import { measure as measureHere } from '../hosts/metrics.js';
import { MAX_LINE, PROTOCOL, encode, parseOrders } from './core/protocol.js';
import { firstLine } from './sync.js';
import { createAlerts } from './alert.js';

export const SYNC_EVERY_MS = 5_000;
const LOG_BUDGET = MAX_LINE / 2; // the log text one report carries at most; the rest goes next time

/**
 * How a machine reaches the coordinator: one line out, one line back. Real: ssh with the key
 * whose forced command is sync. Tests: test/work/fakes/ssh.js.
 * @typedef {{ exchange: (line: string) => Promise<string> }} Transport
 */

/**
 * @typedef {object} MachineDeps
 * @property {import('./core/types.js').Clock} clock
 * @property {string} machine
 * @property {Transport} transport
 * @property {import('./attempt.js').Runner} runner
 * @property {() => Promise<object | null>} measure   metrics, as src/hosts/metrics.js measure gives
 * @property {string} folder                           where it keeps what it ran
 * @property {() => Promise<string | null>} [away]     why it takes nothing now (fleet.yaml `only`), or null
 * @property {(line: string) => void} [say]
 * @property {ReturnType<typeof import('./wake.js').createWake>} [wake]  ends the wait between two syncs: one of its attempts ended
 */

/**
 * @param {MachineDeps} deps
 * @returns {{ step: () => Promise<{ reached: boolean, why?: string }>, run: (signal: AbortSignal) => Promise<void> }}
 */
/** How long the coordinator may not answer before a machine alerts a person (src/work/alert.js). */
export const SILENT_ALERT_MS = 5 * 60_000;

/** How often a machine reads its own sources for the page, and the most it sends of them in one line. */
export const READ_EVERY_MS = 30_000;
export const READING_MOST = 3 * 1024 * 1024;

export function createMachine({ clock, machine, transport, runner, measure, away = async () => null, say = () => {}, wake = null, leaving = () => false, alerts = null, reading = () => null }) {
  let silentSince = null;
  let sent = null; // the reading last sent: each one goes once
  function logsWithin() {
    const out = [];
    let size = 0;
    for (const chunk of runner.logs()) {
      size += chunk.text.length;
      if (size > LOG_BUDGET && out.length) break;
      out.push(chunk);
    }
    return out;
  }

  /** Makes the runner match the wanted set: forget what was acked, stop what is not wanted, start the rest. */
  function follow(orders) {
    runner.forget(orders.ack);
    const wanted = new Set(orders.run.map((spec) => spec.id));
    const why = new Map(orders.stop.map((s) => [s.attempt, s.why]));
    for (const id of runner.running()) if (!wanted.has(id)) runner.stop(id, why.get(id) ?? 'lost');
    for (const spec of orders.run) runner.start(spec);
  }

  async function step() {
    const report = {
      v: PROTOCOL, kind: 'report', machine, sentAt: clock.now(),
      metrics: await measure().catch(() => null),
      // a machine about to restart into a newer runline takes nothing new, and ends once it runs nothing
      away: leaving() ? 'restarting into a newer runline' : await away().catch(() => null),
      attempts: runner.report(), usage: runner.usage(), logs: logsWithin(),
    };
    const fresh = reading();
    if (fresh && fresh !== sent) report.reading = fresh;
    let answer;
    try {
      answer = await transport.exchange(encode(report));
    } catch (error) {
      // the coordinator is out of reach: attempts go on; it requeues them if this lasts past the lease
      say(`the coordinator does not answer: ${error.message}`);
      silentSince ??= clock.now();
      if (clock.now() - silentSince >= SILENT_ALERT_MS) alerts?.bad('coordinator', `runline: the coordinator does not answer ${machine}`, `${machine} cannot reach the coordinator for ${Math.round((clock.now() - silentSince) / 60_000)} minutes: ${String(error.message).slice(0, 160)}`);
      return { reached: false, why: error.message };
    }
    silentSince = null;
    if (report.reading) sent = report.reading;
    alerts?.good('coordinator', `runline: the coordinator answers ${machine} again`, `${machine} reaches the coordinator again.`);
    const got = parseOrders(String(answer).trim(), machine);
    if (!got.ok) {
      say(got.why);
      return { reached: true, why: got.why };
    }
    follow(got.orders);
    return { reached: true };
  }

  async function run(signal) {
    while (!signal.aborted) {
      await step();
      if (leaving() && !runner.running().length) return;
      // an attempt that ended is reported now, not at the next period: its review or merge waits for it
      await (wake ? wake.wait(SYNC_EVERY_MS, signal) : clock.sleep(SYNC_EVERY_MS, signal));
    }
  }

  return { step, run };
}

/** ssh to the coordinator with the key whose forced command is sync; the command asked is not read there. */
export function sshTransport(target, { start = spawn, timeoutMs = 30_000 } = {}) {
  return {
    exchange: (line) => new Promise((resolvePromise, reject) => {
      const child = start('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', '-T', '--', target, 'runline', 'work', 'sync'], { stdio: ['pipe', 'pipe', 'pipe'] });
      const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
      let err = '';
      child.stderr.on('data', (chunk) => {
        err = (err + chunk).slice(-2000);
      });
      child.on('error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
      firstLine(child.stdout).then((answer) => {
        clearTimeout(timer);
        child.kill();
        if (answer) resolvePromise(answer);
        else reject(new Error(`ssh ${target}: no answer${err ? `: ${err.trim()}` : ''}`));
      }, reject);
      child.stdin.end(`${line}\n`);
    }),
  };
}

/** Why a machine whose fleet.yaml `only` says on-power takes nothing now, or null. Reads, never asks a person. */
export async function onBattery({ platform = process.platform, run = execText, list = readdir, read = readFile } = {}) {
  if (platform === 'darwin') {
    const said = await run('pmset', ['-g', 'ps']);
    return said && /Battery Power/.test(said) ? 'on battery' : null;
  }
  if (platform === 'linux') {
    const supplies = await list('/sys/class/power_supply').catch(() => []);
    for (const name of supplies) {
      const kind = String(await read(`/sys/class/power_supply/${name}/type`, 'utf8').catch(() => '')).trim();
      const online = String(await read(`/sys/class/power_supply/${name}/online`, 'utf8').catch(() => '')).trim();
      if (kind === 'Mains' && online === '0') return 'on battery';
    }
  }
  return null;
}

function execText(program, args) {
  return new Promise((resolvePromise) => {
    const child = spawn(program, args, { stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    child.stdout.on('data', (chunk) => {
      out += chunk;
    });
    child.on('error', () => resolvePromise(null));
    child.on('close', (code) => resolvePromise(code === 0 ? out : null));
  });
}

/** `runline work machine [--root <folder>] [--machine <name>] [--coordinator <user@host>]`. Gives the exit code. */
export async function runMachine(args, io) {
  const { print, complain, cwd = process.cwd(), hostname = osHostname() } = io;
  const value = (name) => {
    const at = args.lastIndexOf(name);
    return at >= 0 ? args[at + 1] : undefined;
  };
  const root = resolve(cwd, value('--root') ?? '.');
  const path = join(root, FLEET_FILE);
  let fleet;
  try {
    ({ fleet } = readFleet(await readFile(path, 'utf8'), { file: path }));
  } catch (error) {
    await complain(`${path} cannot be read (${error.code ?? error.message})\n`);
    return 1;
  }
  if (!fleet) {
    await complain(`${path} is refused: run runline work check\n`);
    return 1;
  }
  const name = value('--machine') ?? nameOf(hostname);
  const me = fleet.machines.find((m) => m.name === name);
  if (!me) {
    await complain(`${name} is not a machine of ${path}\n`);
    return 1;
  }
  const coordinator = fleet.machines.find((m) => m.name === fleet.coordinator);
  const target = value('--coordinator') ?? coordinator?.ssh;
  if (!target) {
    await complain(`how to reach the coordinator is not known: name it in ${path}, or give --coordinator user@host\n`);
    return 1;
  }
  const { clock } = await import('./clock.js');
  const { createRunner } = await import('./attempt.js');
  const { createWake } = await import('./wake.js');
  const wake = createWake(clock);
  // one clone per project at <root>/<project>, one folder per attempt under <root>/.runline/attempts
  const folder = me.root ?? root;
  let before = null;
  const measure = async () => {
    const got = await measureHere({ root: me.root ?? root, before });
    before = got.times;
    return got.metrics;
  };
  // what this machine reads of itself, every READ_EVERY_MS with its sources kept warm, for the page of the
  // coordinator's folder: no ssh to it is needed, and a large folder is read in time (docs/contract.md, "Machines")
  const { packReading, readMachine, sourcesOf } = await import('../hosts/self.js');
  const readRoot = me.root ?? root;
  const sources = await sourcesOf({ root: readRoot, home: homedir() });
  let latest = null;
  const good = new Map();
  let reader = null;
  let reading = true;
  // one reading at a time, the next READ_EVERY_MS after the end of the last: a slow folder never piles readings up
  const readSelf = async () => {
    try {
      const packed = packReading(await readMachine(sources, { root: readRoot, home: homedir(), now: Date.now }, good), READING_MOST);
      if (packed) latest = packed;
      else complain(`what this machine reads of itself is above ${READING_MOST} bytes packed, even without its plans: the page asks it over ssh\n`);
    } catch (error) {
      complain(`this machine could not read itself: ${error.message}\n`);
    }
    if (!reading) return;
    reader = setTimeout(readSelf, READ_EVERY_MS);
    reader.unref();
  };
  readSelf();
  const agent = createMachine({
    clock, machine: name, transport: sshTransport(target), measure, folder,
    runner: createRunner({ clock, folder, env: { ...process.env }, onEnd: wake.ring }), wake,
    away: async () => (me.only.includes('on-power') ? onBattery() : null),
    say: (line) => complain(`${line}\n`),
    leaving: () => Boolean(io.update?.signal.aborted),
    alerts: createAlerts({ url: process.env.RUNLINE_ALERT_URL, now: clock.now, say: (line) => complain(`${line}\n`) }),
    reading: () => latest,
  });
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  await print(`machine ${name}, reaching the coordinator at ${target}\n`);
  try {
    await agent.run(controller.signal);
  } finally {
    reading = false;
    clearTimeout(reader);
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
  return 0;
}
