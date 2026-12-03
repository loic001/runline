// The run state (part B, task 3.1): node:sqlite behind this one module, the only file that
// imports it. Tables and keys are TABLES of core/types.js; the interface is State. Loaded only
// by `runline work` commands that need it, so the page and `check` keep Node 22.
// test/work/contracts/state.test.js holds the contract; test/work/fakes/state.js the fake.

/**
 * Opens (creating) the state file in mode 600, WAL, a busy timeout, schema version checked.
 * ':memory:' opens one in memory, for tests.
 * @param {string} path
 * @returns {import('./core/types.js').State}
 */
export function openState(path) {
  throw new Error('not built: 3.1');
}

/**
 * Rebuilds a lost state from what lasts: the attempt branches `run/<change>/<task>/a<n>` of each
 * project's remote and the first report of each machine. History is lost; nothing is run twice.
 * @param {import('./core/types.js').State} state  empty
 * @param {{ branches: { project: string, branch: string, head: string }[], now: number }} input
 * @returns {void}
 */
export function rebuild(state, input) {
  throw new Error('not built: 3.1');
}
