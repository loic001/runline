// The pure core: no file, no network, no clock. Runs in Node and in a browser.
export { SCHEMA, KINDS, STATES, OUTCOMES, RUN_OUTCOMES, readSnapshot, readEntries, readEntry } from './schema.js';
export { LIMITS, attemptState, agentState } from './state.js';
export { merge } from './merge.js';
export { diff, patch } from './diff.js';
export { LIMITS as MACHINE_LIMITS, MACHINE_LOOKS, HISTORY, readMetrics, machineLook, headroom, nextMachine, sampleOf, loadPerCore, ramFree, diskFree } from './machines.js';
