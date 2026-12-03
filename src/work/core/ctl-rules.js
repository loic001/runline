// What `runline work ctl` may do (part D, tasks 5.3, 5.4; part E adds its verbs, 5b.4). Pure:
// a request and a view in, a verdict out. The coordinator applies the effects.

import { RELEASE_VERBS } from './release.js';

/**
 * What a verb asks the coordinator to write. The coordinator applies them in the request's order.
 * @typedef {{ kind: 'control', control: import('./types.js').Control }
 *   | { kind: 'machine', machine: string, drained: { by: string, why: string, at: number } | null }
 *   | { kind: 'placement', project: string | null, paused: boolean }
 *   | { kind: 'approval', approval: import('./types.js').Approval }} Effect
 */

/**
 * What a verb sees: the state as the coordinator holds it at the request's turn.
 * @typedef {object} CtlView
 * @property {number} now
 * @property {{ project: string, people: string[], stages: import('./types.js').Stage[], forbids: string[] }[]} projects
 * @property {import('./types.js').Item[]} items
 * @property {import('./types.js').Control[]} controls
 * @property {import('./types.js').MachineRow[]} machines
 * @property {import('./types.js').StageRun[]} stageRuns
 * @property {import('./types.js').Approval[]} approvals
 * @property {import('./types.js').Request[]} log
 */

/**
 * One verb. `decide` is pure and gives effects or a refusal naming the rule.
 * @typedef {object} CtlVerb
 * @property {string} about
 * @property {string[]} args       names of its arguments, as `item`, `machine`, `stage`, `commit`
 * @property {boolean} acts        false: reads only, never refused for who asks
 * @property {(request: import('./types.js').Request, view: CtlView) => { ok: true, effects: Effect[], result: string } | { ok: false, rule: string }} decide
 */

/** Every verb, D's and E's. A verb is added here and nowhere else. 5.3, 5b.4. */
export const VERBS = {
  ...workVerbs(),
  ...RELEASE_VERBS,
};

function workVerbs() {
  const notBuilt = () => {
    throw new Error('not built: 5.3');
  };
  /** @type {Record<string, CtlVerb>} */
  return {
    status: { about: 'what the coordinator holds, in short', args: [], acts: false, decide: notBuilt },
    items: { about: 'every item, its state, its machine and attempt', args: [], acts: false, decide: notBuilt },
    pause: { about: 'place nothing new, of a project or of all', args: ['project'], acts: true, decide: notBuilt },
    resume: { about: 'place again', args: ['project'], acts: true, decide: notBuilt },
    drain: { about: 'a machine finishes its attempts and takes nothing new', args: ['machine'], acts: true, decide: notBuilt },
    retry: { about: 'a stopped item starts again, its failures counted from here', args: ['item'], acts: true, decide: notBuilt },
    hold: { about: 'an item is not placed until retried', args: ['item'], acts: true, decide: notBuilt },
    log: { about: 'the requests and what came of them', args: [], acts: false, decide: notBuilt },
  };
}

/**
 * A request from the words of the command line and who asked; refused when the verb or an
 * argument is not known. 5.3.
 * @param {string[]} argv
 * @param {import('./types.js').Caller} caller
 * @returns {{ ok: true, verb: string, args: Record<string, string> } | { ok: false, why: string }}
 */
export function parseRequest(argv, caller) {
  throw new Error('not built: 5.3');
}

/**
 * The verdict of one request: the verb's own, after the rules every acting verb shares (an
 * attempt never acts; what the project forbids agents is refused for them, with the rule). 5.4.
 * @param {import('./types.js').Request} request
 * @param {CtlView} view
 * @returns {{ ok: true, effects: Effect[], result: string } | { ok: false, rule: string }}
 */
export function decide(request, view) {
  throw new Error('not built: 5.4');
}
