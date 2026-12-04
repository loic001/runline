// What `runline work ctl` may do (part D, tasks 5.3, 5.4; part E adds its verbs, 5b.4). Pure:
// a request and a view in, a verdict out. The coordinator applies the effects. Results and rules
// hold words as machines, agents and callers gave them: ctl.js makes them printable as it prints.

import { RELEASE_VERBS, liveStages, offerOf, stageStatus } from './release.js';
import { hasControl, hasUnseen } from './secret.js';
import { nearest } from './words.js';
import { parseItemId } from './types.js';

/**
 * What a verb asks the coordinator to write. The coordinator applies them in the request's order.
 * @typedef {{ kind: 'control', control: import('./types.js').Control }
 *   | { kind: 'machine', machine: string, drained: { by: string, why: string, at: number } | null }
 *   | { kind: 'placement', project: string | null, paused: boolean }
 *   | { kind: 'approval', approval: import('./types.js').Approval }
 *   | { kind: 'usage', account: string, cleared: { by: string, at: number } }} Effect
 */

/**
 * What a verb sees: the state as the coordinator holds it at the request's turn.
 * @typedef {object} CtlView
 * @property {number} now
 * @property {{ project: string, people: string[], stages: import('./types.js').Stage[], forbids: string[] }[]} projects
 * @property {string[]} [accounts]  the account labels of `.runline/fleet.yaml`
 * @property {string | null} [owner]  the person `.runline/fleet.yaml` names: repairs a broken stage of a project that names no people
 * @property {import('./types.js').Item[]} items
 * @property {import('./types.js').Control[]} controls
 * @property {import('./types.js').MachineRow[]} machines
 * @property {import('./types.js').StageRun[]} stageRuns
 * @property {import('./types.js').Approval[]} approvals
 * @property {import('./types.js').Request[]} log
 * @property {{ name: string, paused: boolean, by: string | null, why?: string }[]} [paused]  the pause rows of the meta table: a person's, or the merger's after an alarm
 * @property {import('./types.js').Attempt[]} [attempts]  to say where an item is; absent: not said
 * @property {import('./types.js').Merge[]} [merges]
 * @property {Record<string, { state: string, cause: string | null }>} [itemStates]  the state the coordinator derived for each item at its last tick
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

/** The names an argument may have, whatever the verb. */
const ARGUMENTS = ['item', 'machine', 'project', 'stage', 'commit', 'account'];
/** Arguments a verb may leave out. The others of its `args` are required. */
const OPTIONAL = { pause: ['project'], resume: ['project', 'machine'] };
const MAX_VALUE = 200;
const LOG_LINES = 50;
const LIVE = new Set(['ordered', 'running']);

const nameOf = (caller) => (caller.kind === 'attempt' ? `attempt ${caller.attempt}` : caller.kind === 'session' ? `${caller.name} (session)` : caller.said === 'keyboard' ? `${caller.name} (at the keyboard)` : caller.name);
const lastControl = (view, item) => view.controls.findLast((control) => control.item === item) ?? null;

function control(request, view, kind, reason) {
  return { kind: 'control', control: { item: request.args.item, kind, reason, by: request.caller.name, at: view.now, afterAttempt: 0 } };
}

/** The item of the request, or the refusal. */
function itemOf(request, view) {
  const item = view.items.find((candidate) => candidate.id === request.args.item);
  return item ? { item } : { rule: `no item ${request.args.item}` };
}

function stateOf(item, view) {
  const last = lastControl(view, item.id);
  if (last?.kind === 'hold') return `held by ${last.by}`;
  if (last?.kind === 'stop') return `stopped: ${last.reason}`;
  const derived = view.itemStates?.[item.id];
  if (derived?.state === 'stopped') return `stopped: ${derived.cause}`;
  const live = (view.attempts ?? []).filter((a) => a.item === item.id && LIVE.has(a.life.state)).at(-1);
  if (live) return `running on ${live.machine} (${live.id})`;
  const merge = (view.merges ?? []).find((m) => m.item === item.id && m.life.state === 'merging');
  if (merge) return 'merging';
  if (item.wait) return `waiting: ${item.wait.kind} ${item.wait.kind === 'owner' ? `${item.wait.busy} holds ${item.wait.folder}` : `after ${item.wait.after}`}`;
  return 'ready';
}

const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/**
 * Where each merged item is live, by stage: `[[stage, items]]`, the furthest stage first. A
 * project's merges sit in merge order on its integration branch, so a merge commit holds every
 * merge of that project made before it: containment is that order, with no git to read.
 */
function liveByStage(view) {
  const where = new Map();
  for (const { project, stages } of view.projects) {
    const merges = (view.merges ?? []).filter((m) => m.project === project);
    const runs = view.stageRuns.filter((run) => run.project === project);
    for (const [item, stage] of liveStages({ merges, stages, runs })) if (stage) where.set(stage, [...(where.get(stage) ?? []), item]);
  }
  const rank = (stage) => -Math.max(...view.projects.map((p) => p.stages.findIndex((s) => s.name === stage)));
  return [...where].toSorted(([a], [b]) => rank(a) - rank(b));
}

/** The runs that wait for a person's approval, with the people who may give it. */
function awaiting(view) {
  return view.projects.flatMap(({ project, stages }) => view.stageRuns
    .filter((run) => run.project === project && run.life.state === 'awaiting-approval')
    .map((run) => {
      const stage = stages.find((s) => s.name === run.stage);
      // the newest commit the stage before passed: what an approval now deploys (a first stage's merges are not in this view)
      const offered = stage && stage.from !== 'merges' ? offerOf({ runs: view.stageRuns.filter((one) => one.project === project), stage }).offered : null;
      return { project, stage: run.stage, commit: offered ?? run.commit, by: stage?.approve ?? [] };
    }));
}

/** The stages a person should know about: broken, or with a run whose phase could not run and waits to try again. */
function stageTroubles(view) {
  return view.projects.flatMap(({ project, stages }) => stageStatus({ stages, runs: view.stageRuns.filter((run) => run.project === project) })
    .filter((one) => one.state === 'broken' || one.waiting)
    .map((one) => (one.state === 'broken' ? `broken: ${project} ${one.stage}, ${one.why}; runline work ctl repair names the commit that takes it out` : `waiting: ${project} ${one.stage} run ${one.run}, ${one.waiting}`)));
}

/** A pause row of the meta table (`paused:<project>` or `paused:*`), said. */
function pausedLine({ name, by, why }) {
  const project = name.slice('paused:'.length);
  const what = project === '*' ? 'every project' : project;
  if (by === 'merger') return `paused: ${what}, by the merger: ${why}; runline work ctl resume --project ${project} after a look`;
  return `paused: ${what}${by ? `, by ${by}` : ''}`;
}

function status(request, view) {
  const states = view.items.map((item) => stateOf(item, view));
  const count = (start) => states.filter((state) => state.startsWith(start)).length;
  const machines = view.machines.map((m) => (m.drained ? `${m.name} drained by ${m.drained.by} (${m.drained.why})` : m.name));
  const result = [
    `${plural(view.items.length, 'item')}: ${count('held')} held, ${count('running')} running, ${count('stopped')} stopped`,
    `machines: ${machines.join('; ') || 'none'}`,
    `${plural(view.log.length, 'request')} logged`,
    ...liveByStage(view).map(([stage, ids]) => `live in ${stage}: ${ids.toSorted().join(', ')}`),
    ...awaiting(view).map(({ project, stage, commit, by }) => `awaiting approval: ${project} ${stage} ${commit}, by ${by.join(', ')}`),
    ...stageTroubles(view),
    ...(view.paused ?? []).filter((p) => p.paused).map(pausedLine),
    ...Object.entries(view.reviews ?? {}).map(([project, note]) => `reviews: ${project}: ${note}`),
  ].join('\n');
  return { ok: true, effects: [], result };
}

function items(request, view) {
  const width = Math.max(0, ...view.items.map((item) => item.id.length));
  return { ok: true, effects: [], result: view.items.map((item) => `${item.id.padEnd(width)}  ${stateOf(item, view)}`).join('\n') || 'no open item' };
}

function log(request, view) {
  const lines = view.log.slice(-LOG_LINES).map((entry) => {
    const args = Object.entries(entry.args).map(([name, value]) => ` --${name} ${value}`).join('');
    const end = entry.life.state === 'applied' ? `applied, ${entry.life.result}` : entry.life.state === 'refused' ? `refused, ${entry.life.rule}` : 'pending';
    return `#${entry.seq} ${nameOf(entry.caller)} ${entry.verb}${args}: ${end}`;
  });
  return { ok: true, effects: [], result: lines.join('\n') || 'nothing logged yet' };
}

function hold(request, view) {
  const found = itemOf(request, view);
  if (!found.item) return { ok: false, rule: found.rule };
  const already = lastControl(view, found.item.id)?.kind === 'hold';
  return { ok: true, effects: already ? [] : [control(request, view, 'hold', `held by ${request.caller.name}`)], result: `${found.item.id} is held` };
}

function retry(request, view) {
  const found = itemOf(request, view);
  if (!found.item) return { ok: false, rule: found.rule };
  return { ok: true, effects: [control(request, view, 'clear', `retried by ${request.caller.name}`)], result: `${found.item.id} starts again, its failures counted from here` };
}

const hasProject = (view, project) => view.projects.some((p) => p.project === project);

function pause(request, view) {
  const { project } = request.args;
  if (project !== undefined && !hasProject(view, project)) return { ok: false, rule: `no project ${project}` };
  return { ok: true, effects: [{ kind: 'placement', project: project ?? null, paused: true }], result: `nothing new is placed for ${project ?? 'any project'}` };
}

function resume(request, view) {
  const { project, machine } = request.args;
  if (project !== undefined && machine !== undefined) return { ok: false, rule: 'resume takes --project or --machine, not both' };
  if (machine !== undefined) {
    const row = view.machines.find((m) => m.name === machine);
    if (!row) return { ok: false, rule: `no machine ${machine}` };
    return { ok: true, effects: row.drained ? [{ kind: 'machine', machine, drained: null }] : [], result: row.drained ? `${machine} takes work again` : `${machine} is not drained` };
  }
  if (project !== undefined && !hasProject(view, project)) return { ok: false, rule: `no project ${project}` };
  return { ok: true, effects: [{ kind: 'placement', project: project ?? null, paused: false }], result: `work is placed again for ${project ?? 'every project'}` };
}

function drain(request, view) {
  const { machine } = request.args;
  const row = view.machines.find((m) => m.name === machine);
  if (!row) return { ok: false, rule: `no machine ${machine}` };
  if (row.drained) return { ok: true, effects: [], result: `${machine} is already drained by ${row.drained.by}` };
  const name = request.caller.name;
  return { ok: true, effects: [{ kind: 'machine', machine, drained: { by: name, why: `asked by ${name}`, at: view.now } }], result: `${machine} finishes its attempts and takes nothing new` };
}

/** Clears the usage pause of an account: limits said before now pause nothing; the next one pauses again. */
function unpause(request, view) {
  const { account } = request.args;
  if (!(view.accounts ?? []).includes(account)) return { ok: false, rule: `no account ${account} in .runline/fleet.yaml` };
  return { ok: true, effects: [{ kind: 'usage', account, cleared: { by: request.caller.name, at: view.now } }], result: `the usage pause of ${account} is cleared: its machines take work until the next limit` };
}

function workVerbs() {
  /** @type {Record<string, CtlVerb>} */
  return {
    status: { about: 'what the coordinator holds, in short', args: [], acts: false, decide: status },
    items: { about: 'every item, its state, its machine and attempt', args: [], acts: false, decide: items },
    pause: { about: 'place nothing new, of a project or of all', args: ['project'], acts: true, decide: pause },
    resume: { about: 'place again, for a project, for all, or for a drained machine', args: ['project', 'machine'], acts: true, decide: resume },
    drain: { about: 'a machine finishes its attempts and takes nothing new', args: ['machine'], acts: true, decide: drain },
    unpause: { about: 'clear the usage pause of an account, until its next limit', args: ['account'], acts: true, decide: unpause },
    retry: { about: 'a stopped item starts again, its failures counted from here', args: ['item'], acts: true, decide: retry },
    hold: { about: 'an item is not placed until retried', args: ['item'], acts: true, decide: hold },
    log: { about: 'the requests and what came of them', args: [], acts: false, decide: log },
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
  const [verb, ...rest] = argv;
  if (verb === undefined) return { ok: false, why: `which verb? one of ${Object.keys(VERBS).join(', ')}` };
  if (!Object.hasOwn(VERBS, verb)) {
    const near = nearest(verb, Object.keys(VERBS));
    return { ok: false, why: `ctl does not know ${verb.slice(0, 40)}${near ? `, did you mean ${near}?` : ''}` };
  }
  const args = {};
  for (let i = 0; i < rest.length; i += 1) {
    const [flag, inline] = rest[i].startsWith('--') ? rest[i].slice(2).split(/=(.*)/su) : [null];
    if (flag === null) return { ok: false, why: `ctl reads no loose words, name each argument, as --item <value>: ${rest[i].slice(0, 40)}` };
    if (!ARGUMENTS.includes(flag)) return { ok: false, why: `ctl does not know --${flag.slice(0, 40)}; it knows ${ARGUMENTS.map((a) => `--${a}`).join(', ')}` };
    const value = inline !== undefined ? inline : rest[++i];
    if (value === undefined || value === '') return { ok: false, why: `--${flag} needs a value` };
    if (Object.hasOwn(args, flag)) return { ok: false, why: `--${flag} is given twice` };
    if (value.length > MAX_VALUE) return { ok: false, why: `--${flag} is too long, ${MAX_VALUE} characters at most` };
    if (hasControl(value) || hasUnseen(value)) return { ok: false, why: `--${flag} holds a character that cannot be printed` };
    args[flag] = value;
  }
  const optional = OPTIONAL[verb] ?? [];
  const missing = VERBS[verb].args.find((name) => !optional.includes(name) && !Object.hasOwn(args, name));
  if (missing) return { ok: false, why: `${verb} needs --${missing}` };
  return { ok: true, verb, args };
}

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The project's rule that stops this request, or null. A rule is `<verb>` or `<verb> <words of the item's title>`. */
function forbidden(request, view) {
  const project = parseItemId(request.args.item)?.project ?? request.args.project;
  const rules = view.projects.find((p) => p.project === project)?.forbids ?? [];
  const title = view.items.find((item) => item.id === request.args.item)?.title ?? '';
  return rules.find((rule) => {
    const [verb, ...words] = rule.trim().split(/\s+/);
    if (verb !== '*' && verb !== request.verb) return false;
    return words.length === 0 || new RegExp(`(?<![\\p{L}\\p{N}])${escape(words.join(' '))}(?![\\p{L}\\p{N}])`, 'iu').test(title);
  }) ?? null;
}

/**
 * The verdict of one request: the verb's own, after the rules every acting verb shares (an
 * attempt never acts; what the project forbids agents is refused for them, with the rule). 5.4.
 * @param {import('./types.js').Request} request
 * @param {CtlView} view
 * @returns {{ ok: true, effects: Effect[], result: string } | { ok: false, rule: string }}
 */
export function decide(request, view) {
  if (!Object.hasOwn(VERBS, request.verb)) return { ok: false, rule: `ctl does not know ${request.verb.slice(0, 40)}` };
  const verb = VERBS[request.verb];
  if (verb.acts && request.caller.kind === 'attempt') return { ok: false, rule: 'an attempt never acts on the work' };
  const given = Object.keys(request.args);
  if (given.includes('stage') && !verb.args.includes('stage')) return { ok: false, rule: `a stage moves only by promotion, approve and refuse: ${request.verb} does not take --stage` };
  const extra = given.find((name) => !verb.args.includes(name));
  if (extra) return { ok: false, rule: `${request.verb} does not take --${extra}` };
  const rule = verb.acts ? forbidden(request, view) : null;
  if (rule) return { ok: false, rule: `the project forbids it: ${rule}` };
  return verb.decide(request, view);
}
