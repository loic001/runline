// Reads the sources in turns while someone looks, and tells what changed.

import { SCHEMA, diff, merge } from '../core/index.js';
import { readSource } from '../adapter.js';

const REST = 10; // a source rests ten times as long as its reading took,
const MOST = 60_000; // and one minute at most
const SOON = 50; // sources read together are told together
const SETTLE = 100; // a source that watches may tell the same change several times

/** Messages: `{ schema, rev, pending, state }` first, then `{ schema, rev, pending, change }`. */
export function createBoard(adapters, ctx, { every = 3000, tick = 2000, grace = 30_000, timeoutMs = 20_000 } = {}) {
  const listeners = new Set();
  let rev = 0;
  let snapshots = new Map(); // adapter id -> last snapshot
  let state = merge([], { now: ctx.now() });
  let stopReading = null;
  let leaving;

  const pending = () => adapters.map((a) => a.id).filter((id) => !snapshots.has(id));
  const message = (more) => ({ schema: SCHEMA, rev, pending: pending(), ...more });

  function publish() {
    const next = merge([...snapshots.values()], { now: ctx.now() });
    const change = diff(state, next);
    state = next;
    if (!change) return;
    rev += 1;
    const told = message({ change });
    for (const listener of listeners) listener(told);
  }

  let told = null;
  const tellSoon = () => {
    told ??= setTimeout(() => {
      told = null;
      publish();
    }, SOON);
  };

  function start() {
    const into = (snapshots = new Map());
    state = merge([], { now: ctx.now() });
    const stops = adapters.map((adapter) => follow(adapter, ctx, into, { every, timeoutMs, onRead: tellSoon }));
    const timer = setInterval(publish, tick);
    stopReading = () => {
      clearInterval(timer);
      clearTimeout(told);
      told = null;
      for (const stop of stops) stop();
      stopReading = null;
    };
  }

  function leave(listener) {
    if (!listeners.delete(listener) || listeners.size) return;
    // A page that reloads comes back at once.
    leaving = setTimeout(() => stopReading?.(), grace);
  }

  return {
    current: () => ({ rev, pending: pending(), state }),
    subscribe(listener) {
      clearTimeout(leaving);
      if (!stopReading) start();
      listeners.add(listener);
      listener(message({ state }));
      return () => leave(listener);
    },
    close() {
      listeners.clear();
      clearTimeout(leaving);
      stopReading?.();
    },
  };
}

/** Read one source again and again, into `snapshots`. Gives its stop. */
function follow(adapter, ctx, snapshots, { every, timeoutMs, onRead }) {
  let stopped = false;
  let reading = false;
  let again = false;
  let timer;
  let good = null;
  let unwatch;

  async function read() {
    reading = true;
    again = false;
    const began = performance.now();
    const snapshot = await readSource(adapter, ctx, { previous: good, timeoutMs });
    reading = false;
    if (snapshot.source.status !== 'error') good = snapshot.source.status === 'ok' ? snapshot : null;
    snapshots.set(adapter.id, snapshot);
    if (!stopped) onRead();
    plan(again ? SETTLE : Math.max(every, Math.min(MOST, REST * (performance.now() - began))));
  }
  function plan(wait) {
    clearTimeout(timer);
    if (!stopped) timer = setTimeout(read, wait);
  }

  read();
  try {
    unwatch = adapter.watch?.(ctx, () => {
      if (reading) again = true;
      else plan(SETTLE);
    });
  } catch {
    // it is still read in turns
  }
  return () => {
    stopped = true;
    clearTimeout(timer);
    unwatch?.();
  };
}
