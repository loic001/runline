// The adapter contract, and the only way the rest reads an adapter.

import { SCHEMA, readSnapshot } from './core/schema.js';

/**
 * @typedef {object} Context
 * @property {string} root   folder to look at
 * @property {string} home   home folder, so tests can replace it
 * @property {() => number} now  milliseconds
 * @property {AbortSignal} [signal]  aborted when the read takes too long
 *
 * @typedef {object} Adapter  Read only: it never writes, starts or stops anything.
 * @property {string} id      lower case; every id it gives begins with `id:`
 * @property {string} label
 * @property {(ctx: Context) => boolean | Promise<boolean>} detect
 * @property {(ctx: Context) => Promise<object>} read  a whole snapshot
 * @property {(ctx: Context, onChange: () => void) => () => void} [watch]  returns stop
 * @property {(ctx: Context, attemptId: string) => Promise<object[] | null>} [activity]
 *   entries without commands or outputs; null for an id it does not know
 * @property {(ctx: Context, attemptId: string, entryId: string) => Promise<object | null>} [entry]
 *   `{ input, output }` of one entry, opened on demand
 */

export const TIMEOUT_MS = 20_000;
/** A first read finds every file cold, and the caches of the adapter empty: it has this many times longer. */
export const FIRST = 6;

/**
 * Never throws. `previous` is the last good snapshot of this adapter. `timeoutMs`, by default
 * `ctx.timeoutMs` or 20 s, bounds a read again; a read with no good snapshot before has FIRST times as long.
 */
export async function readSource(adapter, ctx, { previous = null, timeoutMs = ctx.timeoutMs ?? TIMEOUT_MS } = {}) {
  const { id, label } = adapter;
  const abort = new AbortController();
  const limit = previous ? timeoutMs : timeoutMs * FIRST;
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`no answer after ${limit < 1000 ? `${limit} ms` : `${Math.round(limit / 1000)} s`}`));
      abort.abort();
    }, limit);
  });
  const work = async () => {
    const own = { ...ctx, signal: abort.signal };
    if (!(await adapter.detect(own))) return { schema: SCHEMA, source: { id, label, status: 'absent', readAt: ctx.now() } };
    const snapshot = await adapter.read(own);
    const { source } = readSnapshot(snapshot);
    if (source.id !== id) throw new Error(`the source is called ${source.id}, not ${id}`);
    return snapshot;
  };
  try {
    return await Promise.race([work(), late]);
  } catch (thrown) {
    const error = told(thrown);
    const source = { id, label, readAt: ctx.now(), ...previous?.source, status: 'error', error };
    return { schema: SCHEMA, ...previous, source };
  } finally {
    clearTimeout(timer);
  }
}

/** A fault of the system holds paths, maybe of other projects: only its code is told. */
function told(thrown) {
  if (thrown?.code && thrown.syscall) return `a file cannot be read (${thrown.code})`;
  return String(thrown?.message ?? thrown).split('\n')[0] || 'unknown error';
}
