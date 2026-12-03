// What `runline work check` says of two files that were read: pure words, no file opened.

import { printable } from './secret.js';
import { stageBranch } from './types.js';
import { sameFolder } from './work-file.js';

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

const soak = (ms) => (ms % 3_600_000 === 0 ? `${ms / 3_600_000}h` : `${ms / 60_000}m`);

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
    guard.blockHosts.length && `blocks ${guard.blockHosts.join(', ')}`,
    guard.protect.length ? `protects ${guard.protect.join(', ')}` : `protects nothing: ${open}`,
    guard.protect.length && open,
  ].filter(Boolean);
  return clean([
    `${file}: read. Project ${work.project}; finished work is merged into ${work.integration}.`,
    ...row('run', [run.length ? run.map((item) => item.change).join(', then ') : 'nothing: no change is listed', ...waits]),
    ...(people.length ? row('people', [people.join(', ')]) : []),
    ...row('tests', [`full: ${tests.full}`, ...Object.entries(tests.folders).map(([folder, command]) => `${folder}: ${command}`)]),
    ...(owned.length ? row('owners', owned) : []),
    ...row('numbered', Object.entries(numbered).map(([name, { folder, name: files }]) => `${name}: ${folder.replace(/\/$/, '')}/${files}`)),
    ...row('agents', [`${agents.rules ? `rules ${agents.rules}` : 'no rules of the project'}, ${agents.timeLimit.written} at most for one attempt, ${many(agents.attempts, 'attempt')} for a task`,
      ...(agents.command ? [`agent: ${agents.command}`] : [])]),
    ...row('guard', guarded),
    ...(release ? row('release', release.stages.map(stageLine)) : []),
    ...defaultsOf(defaults, 'none, every section is written'),
  ]);
}

const reach = (machine) => (machine.local ? 'this machine' : `over ssh ${machine.ssh} in ${machine.root}`);

/** The lines that tell a fleet file as it was read. */
export function describeFleet(fleet, defaults, file) {
  const accounts = Object.entries(fleet.accounts).map(([label, { kind, monthlyCap }]) => `${label} (${kind}${monthlyCap ? `, ${monthlyCap.written} a month at most` : ''})`);
  return clean([
    `${file}: read. ${many(fleet.machines.length, 'machine')}; ${fleet.coordinator ? `the coordinator is ${fleet.coordinator}` : 'no coordinator'}.`,
    ...(accounts.length ? row('accounts', [accounts.join(', ')]) : []),
    ...fleet.machines.flatMap((machine) => {
      const { load, freeMemory, freeDisk } = machine.limits;
      const limits = [load !== null && `above a load of ${load}`, freeMemory && `under ${freeMemory.written} of memory free`, freeDisk && `under ${freeDisk.written} of the disk free`].filter(Boolean);
      return row(machine.name, machine.work ? [
        `${many(machine.slots, 'slot')}, account ${machine.account}, ${reach(machine)}`,
        ...(limits.length ? [`takes nothing ${limits.join(', ')}`] : []),
        ...(machine.only.length ? [`only ${machine.only.join(', ')}`] : []),
      ] : [`shown only: ${machine.slots === 0 ? '0 slots' : 'no slots'}, never given work; ${reach(machine)}`]);
    }),
    ...defaultsOf(defaults, 'none'),
  ]);
}

/**
 * What would be done with both files, as far as it can be said before the queue and the
 * placement exist: the changes in order, and the machines that have slots.
 */
export function describePlan(work, fleet) {
  const changes = work.run.map((item) => item.change);
  const workers = fleet.machines.filter((machine) => machine.work);
  const shown = fleet.machines.filter((machine) => !machine.work).map((machine) => machine.name);
  const why = [!workers.length && 'no machine has slots', !fleet.coordinator && 'no coordinator is named'].filter(Boolean);
  const slots = workers.reduce((sum, machine) => sum + machine.slots, 0);
  return clean([
    'What would be done:',
    ...row('queued', [changes.length ? `the open tasks of ${changes.join(', then ')}${changes.length > 1 ? ', in that order' : ''}` : 'nothing: run lists no change']),
    ...row('machines', [why.length ? `none would take them: ${why.join(', and ')}`
      : `${and(workers.map((machine) => `${machine.name} (${many(machine.slots, 'slot')})`))} would take them, ${many(slots, 'agent')} at once at most${shown.length ? `; ${and(shown)} ${shown.length > 1 ? 'are' : 'is'} shown only` : ''}`]),
    '  Which tasks are open, and which machine takes which, cannot be said yet: the queue and',
    '  the placement are not built (groups 2 and 3 of the plan).',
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

/** The last line of a check with problems: how many, where, and what stops. */
export function describeProblems(inWork, inFleet, workFile, fleetFile) {
  const n = inWork + inFleet;
  if (inWork && inFleet) return `${many(n, 'problem')}: ${inWork} in ${workFile}, ${inFleet} in ${fleetFile}. Nothing was started.`;
  return inWork
    ? `${many(n, 'problem')} in ${workFile}: this project is stopped until it is read. Nothing was started.`
    : `${many(n, 'problem')} in ${fleetFile}: no work is placed on any machine until it is read. Nothing was started.`;
}
