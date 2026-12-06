// What `runline work check` says of two files that were read: pure words, no file opened.

import { printable } from './secret.js';
import { parseItemId, stageBranch } from './types.js';
import { byRoom } from './placement.js';
import { buildQueue, foldersOverlap, touchingTicks } from './queue.js';
import { agentsOf, reviewsNote, sameFolder } from './work-file.js';
import { RUNNERS, accountsOf, placeableRunners } from './runners.js';

const LABEL = 11;
const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const and = (words) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);
/** A label and its lines, the next ones below the first. */
const row = (label, lines) => lines.map((line, i) => `  ${(i ? '' : label).padEnd(Math.max(LABEL, label.length + 1))}${line}`);

/** What is printed is cleaned of what a terminal would obey, whatever the readers let through. */
const clean = (lines) => lines.map(printable);

function defaultsOf(defaults, none) {
  if (!defaults.length) return [`  defaults applied: ${none}`];
  const width = Math.max(...defaults.map((d) => d.key.length)) + 2;
  return ['  defaults applied:', ...defaults.map((d) => `    ${d.key.padEnd(width)}${d.value}`)];
}

const soak = (ms) => (ms % 3_600_000 === 0 ? `${ms / 3_600_000}h` : ms % 60_000 === 0 ? `${ms / 60_000}m` : `${ms / 1_000}s`);

/** One line a stage: where its commit comes from, who approves, how it is deployed, checked and taken back. */
const stageLine = (stage) => [
  `${stage.name}: ${stage.from === 'merges' ? 'the newest merge' : `what ${stage.from} passed`}`,
  stage.approve.length && `approved by ${and(stage.approve)}`,
  stage.deploy.kind === 'branch' ? `deployed by its branch ${stageBranch(stage.name)}` : `deployed by ${stage.deploy.command}`,
  `checked by ${stage.check}${stage.soakMs ? ` for ${soak(stage.soakMs)}` : ''}`,
  stage.rollback && `back by ${stage.rollback}`,
].filter(Boolean).join(', ');

/** The lines that tell a work file as it was read, with the defaults it took. */
export function describeWork(work, defaults, file) {
  const { run, people, tests, owners, numbered, agents, guard, release } = work;
  const waits = run.flatMap((item) => item.waits.map((wait) => `${item.change} ${wait.task} waits for ${wait.after.change} ${wait.after.task}`));
  const owned = Object.entries(owners).flatMap(([change, groups]) => Object.entries(groups).map(([group, folders]) => `${change} ${group}: ${folders.join(', ')}`));
  const open = !guard.protect.some((path) => sameFolder(path) === '.runline') && '.runline/ is not protected, an agent can change this file and the rules it is given';
  const guarded = [
    guard.removeEnv.length && `removes ${guard.removeEnv.join(', ')} from the environment of agents`,
    // read and not enforced yet (docs/work.md, Not built yet): say so, never "blocks"
    guard.blockHosts.length && `names ${guard.blockHosts.join(', ')} to block: not enforced yet, agents can reach ${guard.blockHosts.length === 1 ? 'it' : 'them'}`,
    guard.forbid.length && `refuses in ctl: ${guard.forbid.join(', ')}`,
    guard.protect.length ? `protects ${guard.protect.join(', ')}` : `protects nothing: ${open}`,
    guard.protect.length && open,
  ].filter(Boolean);
  return clean([
    `${file}: read. Project ${work.project}; finished work is merged into ${work.integration}.`,
    ...row('run', [run.length ? run.map((item) => item.change).join(', then ') : 'nothing: no change is listed', ...waits]),
    ...(people.length ? row('people', [people.join(', ')]) : []),
    ...row('tests', [`full: ${tests.full}`, ...Object.entries(tests.folders).map(([folder, command]) => `${folder}: ${command}`),
      ...Object.entries(tests.named ?? {}).map(([name, command]) => `check ${name}: ${command}`)]),
    ...(owned.length ? row('owners', owned) : []),
    ...row('numbered', Object.entries(numbered).map(([name, { folder, name: files }]) => `${name}: ${folder.replace(/\/$/, '')}/${files}`)),
    ...row('agents', agentLines(work)),
    ...row('guard', guarded),
    ...(release ? row('release', release.stages.map(stageLine)) : []),
    ...defaultsOf(defaults, 'none, every section is written'),
  ]);
}

/**
 * The agents row: as before for a file without agents.use or agents.fixes; with them, the fix
 * rounds, each agent with its runner, and who reviews.
 */
function agentLines(work) {
  const { agents } = work;
  const plan = agentsOf(work);
  const rounds = agents.use || agents.fixes !== undefined ? `, ${many(plan.fixes, 'fix round')} before a failure counts` : '';
  const head = `${agents.rules ? `rules ${agents.rules}` : 'no rules of the project'}, ${agents.timeLimit.written} at most for one attempt, ${many(agents.attempts, 'attempt')} for a task${rounds}`;
  if (!agents.use) return [head, ...(agents.command ? [`agent: ${agents.command}`] : [])];
  const told = (agent) => (RUNNERS[agent.runner].line ? [agent.model && `model ${agent.model}`, agent.effort && `effort ${agent.effort}`, agent.command && `runs ${agent.command}`] : [`runs ${agent.command}`]);
  const each = Object.values(plan.use).map((agent) => `${agent.name}: ${[agent.runner, ...told(agent)].filter(Boolean).join(', ')}${agent.name === plan.default ? '; the default' : ''}`);
  const families = new Set(Object.values(plan.use).filter((agent) => RUNNERS[agent.runner].line).map((agent) => agent.runner));
  const first = plan.review ?? plan.default;
  const reviews = families.size > 1 ? `reviews: an agent of another runner than the work's; ${first} when it is one` : `reviews: ${first}`;
  return [head, ...each, reviews];
}

const reach = (machine) => (machine.local ? 'this machine' : `over ssh ${machine.ssh} in ${machine.root}`);

/** The lines that tell a fleet file as it was read. */
export function describeFleet(fleet, defaults, file) {
  const accounts = Object.entries(fleet.accounts).map(([label, { kind, monthlyCap, runner }]) => `${label} (${kind}${monthlyCap ? `, ${monthlyCap.written} a month at most` : ''}${runner ? `, ${runner}` : ''})`);
  // one account of the default runner, written without runner, reads as before
  const heldBy = (machine) => {
    const held = Object.entries(accountsOf(fleet, machine));
    return held.length === 1 && !fleet.accounts[held[0][1]].runner
      ? `account ${held[0][1]}`
      : `accounts ${held.map(([runner, label]) => `${label} (${runner})`).join(', ')}`;
  };
  return clean([
    `${file}: read. ${many(fleet.machines.length, 'machine')}; ${fleet.coordinator ? `the coordinator is ${fleet.coordinator}` : 'no coordinator'}.`,
    ...(accounts.length ? row('accounts', [accounts.join(', ')]) : []),
    ...(fleet.owner ? row('owner', [`${fleet.owner} repairs a broken stage of a project that names no people`]) : []),
    ...fleet.machines.flatMap((machine) => {
      const { load, freeMemory, freeDisk } = machine.limits;
      const limits = [load !== null && `above a load of ${load}`, freeMemory && `under ${freeMemory.written} of memory free`, freeDisk && `under ${freeDisk.written} of the disk free`].filter(Boolean);
      return row(machine.name, machine.work ? [
        `${many(machine.slots, 'slot')}, ${heldBy(machine)}, ${reach(machine)}`,
        ...(limits.length ? [`takes nothing ${limits.join(', ')}`] : []),
        ...(machine.only.length ? [`only ${machine.only.join(', ')}`] : []),
      ] : [`shown only: ${machine.slots === 0 ? '0 slots' : 'no slots'}, never given work; ${reach(machine)}`]);
    }),
    ...defaultsOf(defaults, 'none'),
  ]);
}

const taskOf = (id) => {
  const at = parseItemId(id);
  return at ? `${at.change} ${at.task}` : id;
};
const WAITS = {
  order: (wait) => `after ${taskOf(wait.after)}, the task before it`,
  depends: (wait) => `after ${taskOf(wait.after)}, which it waits for`,
  owner: (wait) => `its folder ${wait.folder} is taken by ${taskOf(wait.busy)}`,
};

/**
 * What would be done now with both files and the tasks.md of each listed change (null: not
 * there): the queue as the coordinator builds it, the items that start and on which machine, the
 * others with why they wait. Nothing runs yet, so a machine takes work by its slots alone, in the
 * coordinator's order of machines, and two items whose folders overlap never start together.
 * @param {object} work
 * @param {object} fleet
 * @param {Record<string, string | null>} tasks
 */
export function describePlan(work, fleet, tasks) {
  const workers = fleet.machines.filter((machine) => machine.work);
  const shown = fleet.machines.filter((machine) => !machine.work).map((machine) => machine.name);
  const why = [!workers.length && 'no machine has slots', !fleet.coordinator && 'no coordinator is named'].filter(Boolean);
  const slots = workers.reduce((sum, machine) => sum + machine.slots, 0);
  const queue = buildQueue({ work, tasks });
  const rooms = why.length ? [] : workers.map((machine) => ({ name: machine.name, busy: false, room: machine.slots }));
  const started = [];
  const waiting = [];
  for (const item of queue.items) {
    const taken = started.find((one) => foldersOverlap(item.folders, one.item.folders) !== null);
    const wait = item.wait ?? (taken ? { kind: 'owner', busy: taken.item.id, folder: foldersOverlap(item.folders, taken.item.folders) } : null);
    if (wait) {
      waiting.push(`${taskOf(item.id)}: ${WAITS[wait.kind](wait)}`);
      continue;
    }
    const best = rooms.filter((r) => r.room > 0).sort(byRoom(fleet.coordinator))[0];
    if (!best) {
      waiting.push(`${taskOf(item.id)}: no slot is free`);
      continue;
    }
    best.room -= 1;
    started.push({ item, machine: best.name });
  }
  const missing = work.run.map((one) => one.change).filter((change) => tasks[change] == null);
  const reviews = reviewsNote(agentsOf(work), placeableRunners(fleet));
  return clean([
    'What would be done now:',
    ...(work.run.length ? [] : row('queued', ['nothing: run lists no change'])),
    ...(started.length ? row('start', started.map(({ item, machine }) => `${taskOf(item.id)} on ${machine}${work.agents.use ? `, agent ${item.agent}` : ''}`)) : work.run.length ? row('start', ['nothing']) : []),
    ...row('waiting', waiting),
    ...row('person', queue.persons.map((p) => `${p.change} ${p.task} waits for a person: ${p.reason}`)),
    ...row('refused', queue.refused.map((r) => `${r.change}: ${r.reason}`)),
    ...row('warned', (queue.warned ?? []).map((r) => `${r.change}: ${r.reason}`)),
    ...row('missing', missing.map((change) => `${change} has no tasks.md in this folder`)),
    ...row('reviews', reviews ? [`${work.project}: ${reviews}`] : []),
    ...row('machines', [why.length ? `none takes work: ${why.join(', and ')}`
      : `${and(workers.map((machine) => `${machine.name} (${many(machine.slots, 'slot')})`))} take work, ${many(slots, 'agent')} at once at most${shown.length ? `; ${and(shown)} ${shown.length > 1 ? 'are' : 'is'} shown only` : ''}`]),
    `  The tasks are read in this folder; the coordinator reads them on ${work.integration}. Here a machine`,
    '  takes work by its slots; when it runs, by its load and memory too.',
  ]);
}

/**
 * Why a fleet cannot run as written, or null: its release machine is not its coordinator. The
 * stages run in the coordinator's process; no other machine runs them yet.
 * @param {{ coordinator: string | null, release: string | null }} fleet
 * @returns {string | null}  the message, for the key `release`
 */
export function releaseElsewhere(fleet) {
  if (!fleet.coordinator || !fleet.release || fleet.release === fleet.coordinator) return null;
  return `is ${fleet.release}, not the coordinator ${fleet.coordinator}: the deploy and check commands run in the coordinator's process, and no other machine runs them yet. Remove release, or name ${fleet.coordinator}`;
}

/** One warning a pair of task lines that touch while their groups can run together (touchingTicks). */
export function describeTouching(work, tasks) {
  return clean(touchingTicks({ work, tasks }).map(({ change, line, task, next }) => `Warning: openspec/changes/${change}/tasks.md:${line} and :${line + 1}, tasks ${task} and ${next} touch, and their groups can run together: two ticks merged at once conflict. Put a line between them (docs/work.md, "Writing tasks.md").`));
}

/** The last line of a check with problems: how many, where, and what stops. */
export function describeProblems(inWork, inFleet, workFile, fleetFile) {
  const n = inWork + inFleet;
  if (inWork && inFleet) return `${many(n, 'problem')}: ${inWork} in ${workFile}, ${inFleet} in ${fleetFile}. Nothing was started.`;
  return inWork
    ? `${many(n, 'problem')} in ${workFile}: this project is stopped until it is read. Nothing was started.`
    : `${many(n, 'problem')} in ${fleetFile}: no work is placed on any machine until it is read. Nothing was started.`;
}
