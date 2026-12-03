// The doorbell of a loop. The coordinator ticks every few seconds, and at once when something it
// waits for happens: a machine's line with a finished attempt, a merge job or a stage phase that
// ended, a ctl request. The machine agent syncs every few seconds, and at once when one of its
// attempts ends. A ring never decides anything: it only makes the next tick come sooner, so the
// loop stays the one writer of decisions and a lost ring costs at most one period.
import { createConnection, createServer } from 'node:net';
import { rmSync } from 'node:fs';

/** The socket beside the coordinator's state that sync and ctl ring. */
export const WAKE_FILE = '.runline/wake.sock';
const RING_MS = 500;

/**
 * @param {import('./core/types.js').Clock} clock
 * @returns {{ ring: (why?: string) => void, wait: (ms: number, signal?: AbortSignal) => Promise<string> }}
 *   wait: resolves with `period` after `ms`, `stopped` on abort, or the reason of the first ring
 *   since the last wait ended. A ring ends every wait under way; rings while no one waits are
 *   kept as one, for the next wait.
 */
export function createWake(clock) {
  let rung = null;
  const waiting = new Set();
  return {
    ring(why = 'ring') {
      if (waiting.size) for (const answer of waiting) answer(why);
      else rung ??= why;
    },
    async wait(ms, signal) {
      if (rung) {
        const why = rung;
        rung = null;
        return why;
      }
      if (signal?.aborted) return 'stopped';
      const stop = new AbortController();
      let answer;
      const onAbort = () => answer('stopped');
      signal?.addEventListener('abort', onAbort, { once: true });
      try {
        return await new Promise((resolve) => {
          answer = resolve;
          waiting.add(answer);
          clock.sleep(ms, stop.signal).then(() => resolve('period'));
        });
      } finally {
        waiting.delete(answer);
        stop.abort();
        signal?.removeEventListener('abort', onAbort);
      }
    },
  };
}

/**
 * Listens on a unix socket: any connection rings. A file left at `path` by a process that died is
 * removed first: the coordinator holds its lock, so no other listener can be there.
 * @param {string} path
 * @param {(why: string) => void} ring
 * @returns {Promise<{ close: () => Promise<void> }>}
 */
export function listenWake(path, ring) {
  rmSync(path, { force: true });
  const server = createServer((socket) => {
    ring('socket');
    socket.on('error', () => {});
    socket.end();
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(path, () => {
      server.off('error', reject);
      resolve({
        close: () => new Promise((done) => {
          server.close(() => {
            rmSync(path, { force: true });
            done();
          });
        }),
      });
    });
  });
}

/**
 * Rings the loop listening at `path`. Never fails and never waits long: with no listener, the
 * loop's next period reads the same rows. Gives whether a listener heard it.
 * @param {string} path
 * @returns {Promise<boolean>}
 */
export function ringAt(path) {
  return new Promise((resolve) => {
    const socket = createConnection(path);
    let heard = false;
    const done = () => {
      clearTimeout(timer);
      socket.destroy();
      resolve(heard);
    };
    const timer = setTimeout(done, RING_MS);
    socket.on('connect', () => {
      heard = true;
      socket.end();
    });
    socket.on('close', done);
    socket.on('error', done);
  });
}
