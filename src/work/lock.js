// The coordinator lock (part B, task 3.2): one coordinator per fleet, no election. A file made
// with O_EXCL beside the state, holding { machine, pid, startedAt }; a lock whose pid is not
// alive on this machine is stale and taken over.

/** Thrown when another coordinator holds the lock. */
export class Held extends Error {
  /** @param {{ machine: string, pid: number, startedAt: number }} holder */
  constructor(holder) {
    super(`another coordinator holds the lock: ${holder.machine}, pid ${holder.pid}`);
    this.holder = holder;
  }
}

/**
 * @param {string} path
 * @param {{ machine: string, pid: number, now: number, alive?: (pid: number) => boolean }} me
 * @returns {{ release: () => void }}  throws Held
 */
export function takeLock(path, me) {
  throw new Error('not built: 3.2');
}
