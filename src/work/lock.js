// The coordinator lock (part B, task 3.2): one coordinator per fleet, no election. A file beside
// the state holding { machine, pid, startedAt }, made whole or not at all: written aside, then
// linked into place, which fails when the lock exists. A lock whose pid is not alive on this
// machine is stale and taken over; a lock of another machine, or one that cannot be read, is held.
import { linkSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';

/** Where the coordinator's lock sits, beside its state. */
export const LOCK_FILE = '.runline/coordinator.lock';

/** Thrown when another coordinator holds the lock. */
export class Held extends Error {
  /** @param {{ machine: string, pid: number, startedAt: number }} holder */
  constructor(holder) {
    super(`another coordinator holds the lock: ${holder.machine}, pid ${holder.pid}`);
    this.holder = holder;
  }
}

const UNKNOWN = Object.freeze({ machine: 'an unknown machine', pid: 0, startedAt: 0 });

const isAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
};

function read(path) {
  try {
    const text = readFileSync(path, 'utf8');
    const holder = JSON.parse(text);
    if (typeof holder?.machine !== 'string' || !Number.isSafeInteger(holder.pid) || !Number.isSafeInteger(holder.startedAt)) return { text, holder: UNKNOWN };
    return { text, holder: { machine: holder.machine, pid: holder.pid, startedAt: holder.startedAt } };
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    return { text: null, holder: UNKNOWN };
  }
}

/** Puts `text` at `path` whole, or throws EEXIST and leaves what is there. */
function create(path, text, pid) {
  const aside = `${path}.${pid}.tmp`;
  writeFileSync(aside, text, { mode: 0o600 });
  try {
    linkSync(aside, path);
  } finally {
    unlinkSync(aside);
  }
}

const removeIf = (path, text) => {
  if (read(path)?.text === text) unlinkSync(path);
};

/**
 * Whether a coordinator holds the lock at `path` now: a lock that cannot be read, or of a process
 * alive on this machine, holds; no lock, or one whose process is gone, does not.
 * @param {string} path
 * @param {{ alive?: (pid: number) => boolean }} [options]
 */
export function isHeld(path, { alive = isAlive } = {}) {
  const found = read(path);
  if (!found) return false;
  return found.holder === UNKNOWN || alive(found.holder.pid);
}

/**
 * @param {string} path
 * @param {{ machine: string, pid: number, now: number, alive?: (pid: number) => boolean }} me
 * @returns {{ release: () => void }}  throws Held
 */
export function takeLock(path, { machine, pid, now, alive = isAlive }) {
  const text = JSON.stringify({ machine, pid, startedAt: now });
  const stale = (holder) => holder.machine === machine && (holder.pid === pid || !alive(holder.pid));
  for (let round = 0; round < 3; round += 1) {
    try {
      create(path, text, pid);
      return { release: () => removeIf(path, text) };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    const found = read(path);
    if (!found) continue;
    if (!stale(found.holder)) throw new Held(found.holder);
    // Two coordinators may judge the same lock stale: the one that makes the takeover file removes it.
    const takeover = `${path}.takeover`;
    try {
      create(takeover, text, pid);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const other = read(takeover);
      if (other && stale(other.holder)) removeIf(takeover, other.text);
      continue;
    }
    try {
      removeIf(path, found.text);
    } finally {
      unlinkSync(takeover);
    }
  }
  throw new Held(read(path)?.holder ?? UNKNOWN);
}
