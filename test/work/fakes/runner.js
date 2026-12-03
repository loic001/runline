// A runner in memory, with the Runner interface of src/work/attempt.js, for the machine agent's
// tests. `finish(id, report)` ends an attempt as a test wants.

export function fakeRunner(clock) {
  const attempts = new Map();
  const started = new Set();
  return {
    started,
    start(spec) {
      if (started.has(spec.id)) return;
      started.add(spec.id);
      attempts.set(spec.id, { id: spec.id, state: 'running', startedAt: clock.now(), head: null });
    },
    stop(id, why) {
      const a = attempts.get(id);
      if (a?.state === 'running') attempts.set(id, { id, state: 'requeued', endedAt: clock.now(), why });
    },
    finish(id, report) {
      attempts.set(id, { id, ...report });
    },
    report: () => [...attempts.values()],
    usage: () => [],
    logs: () => [],
    forget(ack) {
      for (const id of ack.attempts) if (attempts.get(id)?.state !== 'running') attempts.delete(id);
    },
    running: () => [...attempts.values()].filter((a) => a.state === 'running').map((a) => a.id),
  };
}
