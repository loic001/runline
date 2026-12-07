// Another machine is read by asking it over ssh, never by opening a port.
// The command is an argument list; the other machine joins it for its shell, so
// the config takes only plain names and paths (config.js).

import { spawn } from 'node:child_process';
import { KINDS, SCHEMA } from '../core/index.js';
import { redact } from '../redact.js';

const TIMEOUT = 25_000;
// What another machine sends is not trusted in size. A real answer is about 1 MB
// for 200 agents; each of the 32 machines is joined, merged and diffed every 2 s,
// so 32 full machines must stay well under that.
export const MOST = 8 * 1024 * 1024; // the answer of a machine, at most
export const EACH = 1000; // entries of each kind a machine may send, all its snapshots together

/** `[program, args]`, for spawn without a shell. */
export function sshCommand(host) {
  // Without a path to runline (.runline/fleet.yaml allows it), the runline command of that machine.
  const runline = host.runline ? [host.node ?? 'node', host.runline] : ['runline'];
  return ['ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', '--', host.ssh, ...runline, '--json', '--metrics', '--root', host.root]];
}

/** A reading that failed, with words for the page. */
export class Unreachable extends Error {}

/**
 * Ask the machine once. Gives `{ metrics, snapshots, sentAt, gotAt }`; throws an Unreachable.
 * `start` is spawn, replaced by the tests.
 */
export function pull(host, { start = spawn, timeoutMs = TIMEOUT, most = MOST, now = Date.now } = {}) {
  const [program, args] = sshCommand(host);
  const sentAt = now();
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = start(program, args, { stdio: ['ignore', 'pipe', 'pipe'], env: process.env });
    } catch {
      return reject(new Unreachable('ssh cannot be started'));
    }
    const out = [];
    let size = 0;
    let err = '';
    let failed = null;
    const fail = (why) => {
      failed ??= why;
      child.kill('SIGKILL');
    };
    const timer = setTimeout(() => fail(`no answer after ${Math.round(timeoutMs / 1000)} s`), timeoutMs);
    child.stdout.on('data', (part) => {
      size += part.length;
      if (size > most) fail('its answer is too long');
      else out.push(part);
    });
    child.stderr.on('data', (part) => {
      if (err.length < 4000) err += part;
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(new Unreachable(error.code === 'ENOENT' ? 'ssh is not installed here' : 'ssh cannot be started'));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (failed) return reject(new Unreachable(failed));
      if (code === 255) return reject(new Unreachable(`ssh failed: ${firstLine(err) || 'no reason given'}`));
      if (code !== 0) return reject(new Unreachable(`runline there failed (exit ${code}): ${firstLine(err) || 'no reason given'}`));
      try {
        resolve({ ...readAnswer(Buffer.concat(out).toString('utf8')), sentAt, gotAt: now() });
      } catch (error) {
        reject(new Unreachable(error.message));
      }
    });
  });
}

const firstLine = (text) => redact(text.split('\n').map((l) => l.trim()).find(Boolean) ?? '').slice(0, 200);

/** What `runline --json --metrics` prints. The snapshots are checked later, by the core. */
export function readAnswer(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('its answer is not JSON: is runline there recent enough for --metrics?');
  }
  if (raw?.schema !== SCHEMA) throw new Error(`its runline speaks schema ${JSON.stringify(raw?.schema)}, not ${SCHEMA}`);
  if (raw.kind !== 'machine' || !Array.isArray(raw.snapshots)) throw new Error('its answer is not a reading of a machine');
  return { metrics: raw.metrics, snapshots: capped(raw.snapshots.slice(0, 32)) };
}

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** At most EACH entries of each kind for the machine; what is dropped is counted in the skipped of its source. */
export function capped(snapshots) {
  const left = Object.fromEntries(KINDS.map((kind) => [kind, EACH]));
  return snapshots.map((raw) => {
    if (!isObject(raw)) return raw;
    const out = { ...raw };
    let dropped = 0;
    for (const kind of KINDS) {
      if (!Array.isArray(raw[kind])) continue;
      out[kind] = raw[kind].slice(0, left[kind]);
      left[kind] -= out[kind].length;
      dropped += raw[kind].length - out[kind].length;
    }
    if (dropped && isObject(raw.source)) {
      const before = Number.isInteger(raw.source.skipped) && raw.source.skipped >= 0 ? raw.source.skipped : 0;
      out.source = { ...raw.source, skipped: before + dropped };
    }
    return out;
  });
}
