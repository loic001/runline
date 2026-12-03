// The coordinator (part B, tasks 3.1, 3.2, 3.6): holds the lock, then ticks. One tick reads
// what is, asks the pure parts what to do, and writes the difference. Every step converges:
// a tick run twice, or after a crash at any point, leaves the same state.
//
// One tick, in this order (docs/work-architecture.md, "The loop"):
//   1. read fleet.yaml and each project (src/work/project.js)
//   2. apply the inbox: machine reports, in seq order (attempt moves, usage, logs)
//   3. apply ctl requests in seq order (src/work/ctl.js applyRequests)
//   4. decide: queue (A), next runs (C), pacing (C), placement (B), reservations (A)
//   5. write attempts, orders per machine, events; the merger (D) and stage runner (E) step
//   6. write status.json every 15 s (core/status.js), by rename

/**
 * Everything the coordinator touches from outside, given.
 * @typedef {object} CoordinatorDeps
 * @property {import('./core/types.js').Clock} clock
 * @property {import('./core/types.js').State} state
 * @property {string} root            the folder of fleet.yaml and of the state
 * @property {string[]} projects       the folders of the projects' clones
 * @property {string} machine          this machine's name in fleet.yaml
 * @property {(folder: string) => Promise<import('./project.js').ProjectSnapshot>} readProject
 * @property {{ step: (now: number) => Promise<void> }[]} workers  mergers (D) and stage runners (E)
 */

/**
 * @param {CoordinatorDeps} deps
 * @returns {{ tick: () => Promise<void>, run: (signal: AbortSignal) => Promise<void> }}
 */
export function createCoordinator(deps) {
  throw new Error('not built: 3.1');
}

/** `runline work coordinator [--root <folder>] [--project <folder>]...`. Gives the exit code. */
export async function runCoordinator(args, io) {
  throw new Error('not built: 3.2');
}
