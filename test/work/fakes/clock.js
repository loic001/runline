// A clock that moves only when told. `sleep` resolves once `advance` passes its time.

/** @returns {import('../../../src/work/core/types.js').Clock & { advance: (ms: number) => Promise<void>, sleepers: () => number }} */
export function fakeClock(start = Date.UTC(2026, 0, 5, 9)) {
  let now = start;
  let waiting = [];
  return {
    now: () => now,
    sleep: (ms, signal) => new Promise((resolve) => {
      const entry = { at: now + ms, resolve };
      waiting.push(entry);
      signal?.addEventListener('abort', () => resolve(), { once: true });
    }),
    async advance(ms) {
      now += ms;
      const due = waiting.filter((w) => w.at <= now);
      waiting = waiting.filter((w) => w.at > now);
      for (const w of due) w.resolve();
      await new Promise((resolve) => setImmediate(resolve));
    },
    sleepers: () => waiting.length,
  };
}
