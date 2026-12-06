// `runline work`: the only part of runline that will start, stop or move work.
// The page never imports this file, only src/work/core (test/work/boundary.test.js).

import { check } from './check.js';
import { init } from './init.js';
import { nearest } from './core/index.js';

// Loaded only when called: `check` and `init` must not load node:sqlite, which the others need.
const later = (file, name) => async (args, io) => (await import(file))[name](args, io);

/**
 * Every subcommand, in the order of the help. With `group`, it is not built yet: its `run` is a
 * skeleton that throws `not built: <task>`, said as not built. A builder drops `group` when done.
 */
export const COMMANDS = {
  check: { about: 'read .runline/work.yaml and .runline/fleet.yaml, print every problem or what was read', run: check },
  init: { about: 'write both files, commented, from what this folder holds; never over a file', run: init },
  coordinator: { about: 'hold the queue and the leases of a fleet', run: later('./coordinator.js', 'runCoordinator') },
  machine: { about: 'take work from the coordinator on this machine', run: later('./machine.js', 'runMachine') },
  sync: { about: 'what a machine says to the coordinator, over ssh', run: later('./sync.js', 'runSync') },
  ctl: { about: 'status, items, pause, resume, drain, retry, hold, log, approve, refuse', run: later('./ctl.js', 'runCtl') },
  report: { about: 'what a run did, and what held it back; --compare <state A> <state B>', run: later('./proof.js', 'runReport') },
  plan: { about: 'write one OpenSpec change for a goal with an agent, check it, start nothing', run: later('./plan.js', 'runPlan') },
  local: { about: 'the coordinator and this machine in one process, with no ssh', run: later('./local.js', 'runLocal') },
  service: { about: 'run the coordinator or a machine as a service of this user: at boot, again after any end', run: later('./service.js', 'runService') },
};

const built = () => Object.entries(COMMANDS).filter(([, command]) => command.group === undefined);
const unbuilt = () => Object.entries(COMMANDS).filter(([, command]) => command.group !== undefined);
const line = ([name, { about }]) => `  runline work ${name.padEnd(12)}${about}\n`;

export const help = () => `runline work: run the tasks of a project on your machines.

${built().map(line).join('')}${unbuilt().length ? `\nNot built yet:\n${unbuilt().map(line).join('')}` : ''}
    --root <folder>    read this folder instead of the current one
    --help

check and init start nothing: they read the two files and say what they found.
`;
export const WORK_HELP = help();

/** Gives the exit code. `cwd` and `hostname` are given by the caller, so tests choose them. */
export async function workMain(args, { print, complain, cwd, hostname, update = null }) {
  const [name, ...rest] = args;
  if (name === undefined || name === '--help' || name === '-h') {
    await print(help());
    return 0;
  }
  const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : null;
  if (!command) {
    const near = name.startsWith('-') ? null : nearest(name, Object.keys(COMMANDS));
    await complain(`runline work does not know ${name.slice(0, 40)}${near ? `, did you mean ${near}?` : ''}\nTry runline work --help\n`);
    return 2;
  }
  try {
    return await command.run(rest, { print, complain, cwd, hostname, update });
  } catch (error) {
    if (!/^not built: /.test(error?.message ?? '')) throw error;
    await complain(`runline work ${name} is not built yet: it comes with group ${command.group} of the plan (openspec/changes/${command.plan ?? 'runline-work'}/tasks.md).\nNothing was started.\n`);
    return 1;
  }
}
