// The real clock. Every shell takes a Clock (core/types.js) so tests give test/work/fakes/clock.js.
import { setTimeout as wait } from 'node:timers/promises';

/** @type {import('./core/types.js').Clock} */
export const clock = Object.freeze({
  now: () => Date.now(),
  sleep: (ms, signal) => wait(ms, undefined, { signal }).catch((error) => {
    if (error.name !== 'AbortError') throw error;
  }),
});
