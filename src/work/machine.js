// The machine agent (part B, task 3.3): on each machine, every few seconds, measures itself,
// asks the runner (part C) what its attempts did, sends one Report over ssh to the
// coordinator's forced command, and makes its attempts match the Orders it gets back.
// What it ran is kept in its own folder, one file an attempt, so a restart starts nothing twice.

/**
 * How a machine reaches the coordinator: one line out, one line back. Real: ssh with the key
 * whose forced command is sync. Tests: test/work/fakes/ssh.js.
 * @typedef {{ exchange: (line: string) => Promise<string> }} Transport
 */

/**
 * @typedef {object} MachineDeps
 * @property {import('./core/types.js').Clock} clock
 * @property {string} machine
 * @property {Transport} transport
 * @property {import('./attempt.js').Runner} runner
 * @property {() => Promise<object | null>} measure   metrics, as src/hosts/metrics.js measure gives
 * @property {string} folder                           where it keeps what it ran
 */

/**
 * @param {MachineDeps} deps
 * @returns {{ step: () => Promise<void>, run: (signal: AbortSignal) => Promise<void> }}
 */
export function createMachine(deps) {
  throw new Error('not built: 3.3');
}

/** `runline work machine [--root <folder>]`. Gives the exit code. */
export async function runMachine(args, io) {
  throw new Error('not built: 3.3');
}
