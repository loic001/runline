// The machines, read in turns while someone looks: this one every 5 seconds,
// the others over ssh every `every` seconds, less often while they do not answer.
// A machine that does not answer stays, with its last state.

import { HISTORY, machineLook, readMetrics, sampleOf } from '../core/machines.js';
import { measure } from './metrics.js';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pull, readAnswer } from './ssh.js';

/** How old the reading a machine sent with its sync may be, to be shown instead of asking it over ssh. */
export const SYNCED_FRESH_MS = 60_000;

/**
 * The reading `runline work machine` sent with its last sync, as sync left it in `<root>/.runline/machines`,
 * checked as an answer over ssh is; null when there is none, or it is older than SYNCED_FRESH_MS.
 */
export function syncedReading(root, name, now) {
  const path = join(root, '.runline', 'machines', `${name}.json`);
  try {
    const at = statSync(path).mtimeMs;
    if (now - at > SYNCED_FRESH_MS) return null;
    return { ...readAnswer(readFileSync(path, 'utf8')), sentAt: at, gotAt: at };
  } catch {
    return null;
  }
}

const LOCAL_EVERY = 5000;
const SLOWEST = 5 * 60_000; // back-off: twice as long after each failure, five minutes at most

/**
 * `hosts` from config.js. `read` and `ask` are replaced by the tests and the demo;
 * `second`: the milliseconds of a second of `every`, shorter in tests.
 */
export function createFleet({ hosts, root, now = Date.now, read = measure, ask = pull, synced = (name) => syncedReading(root, name, now()), localEvery = LOCAL_EVERY, slowest = SLOWEST, second = 1000 }) {
  const local = hosts.find((h) => h.local);
  const all = hosts.map((host, rank) => ({
    host, rank, metrics: null, history: [], reachable: true, downSince: null, error: null,
    failures: 0, lastReadAt: null, nextAt: null, skew: null, snapshots: [],
  }));
  let turn = 0; // what was asked before a stop is dropped
  let times = null;
  let timers = new Set();
  let onChange = () => {};

  function later(m, wait) {
    const mine = turn;
    m.nextAt = now() + wait;
    const timer = setTimeout(() => {
      timers.delete(timer);
      if (mine === turn) readOne(m);
    }, wait);
    timers.add(timer);
  }

  function got(m, raw, middle) {
    const metrics = readMetrics(raw);
    m.metrics = metrics;
    m.lastReadAt = now();
    m.skew = metrics?.readAt != null && middle != null ? Math.round(metrics.readAt - middle) : null;
    if (metrics) m.history = [...m.history, sampleOf(metrics)].slice(-HISTORY);
  }

  async function readOne(m) {
    const mine = turn;
    if (m.host.local) {
      try {
        const reading = await read({ root, before: times, now });
        if (mine !== turn) return;
        times = reading.times;
        got(m, reading.metrics, null);
        m.error = null;
      } catch {
        if (mine !== turn) return;
        m.error = 'its load cannot be read';
      }
      onChange();
      return later(m, localEvery);
    }
    try {
      // what the machine sent with its sync, when fresh: no ssh, and its sources were read warm
      const fromSync = synced(m.host.name);
      const answer = fromSync ?? await ask(m.host, { now });
      if (mine !== turn) return;
      Object.assign(m, { snapshots: answer.snapshots, reachable: true, downSince: null, error: null, failures: 0, via: fromSync ? 'sync' : 'ssh' });
      got(m, answer.metrics, (answer.sentAt + answer.gotAt) / 2);
      later(m, m.host.every * second);
    } catch (error) {
      if (mine !== turn) return;
      m.failures += 1;
      Object.assign(m, { reachable: false, downSince: m.downSince ?? now(), error: String(error?.message ?? error).slice(0, 300) });
      later(m, Math.min(slowest, m.host.every * second * 2 ** m.failures));
    }
    onChange();
  }

  return {
    localName: local.name,
    start(changed) {
      onChange = changed;
      for (const m of all) readOne(m);
    },
    stop() {
      turn += 1;
      for (const timer of timers) clearTimeout(timer);
      timers = new Set();
      onChange = () => {};
    },
    /** What the other machines sent last, for joinMachines. */
    remotes: () => all.filter((m) => !m.host.local).map((m) => ({ name: m.host.name, snapshots: m.snapshots, reachable: m.reachable, error: m.error })),
    /** The machines, as the state carries them. */
    machines: () => all.map((m) => ({
      id: m.host.name, name: m.host.name, rank: m.rank, local: m.host.local, ssh: m.host.ssh ?? null,
      ...machineLook(m), reachable: m.reachable, downSince: m.downSince, error: m.error, failures: m.failures,
      lastReadAt: m.lastReadAt, nextAt: m.nextAt, skew: m.skew, metrics: m.metrics, history: m.history,
      ...(m.via === 'sync' && { via: 'sync' }),
    })),
  };
}
