// `runline work`: the only part of runline that will start, stop or move work.
// The page never imports this file, only src/work/core (test/work/boundary.test.js).

import { check } from './check.js';
import { init } from './init.js';
import { nearest } from './core/index.js';

/** Every subcommand, in the order of the help. Without `run`, it is not built yet. */
export const COMMANDS = {
  check: { about: 'read .runline/work.yaml and .runline/fleet.yaml, print every problem or what was read', group: 1, run: check },
  init: { about: 'write both files, commented, from what this folder holds; never over a file', group: 1, run: init },
  coordinator: { about: 'hold the queue and the leases of a fleet', group: 3 },
  machine: { about: 'take work from the coordinator on this machine', group: 3 },
  sync: { about: 'what a machine says to the coordinator, over ssh', group: 3 },
  ctl: { about: 'status, items, pause, resume, drain, retry, hold, log', group: 5 },
};

const built = () => Object.entries(COMMANDS).filter(([, command]) => command.run);
const line = ([name, { about }]) => `  runline work ${name.padEnd(12)}${about}\n`;

export const help = () => `runline work: run the tasks of a project on your machines.

${built().map(line).join('')}${built().length ? '\nNot built yet:\n' : 'None is built yet:\n'}${Object.entries(COMMANDS).filter(([, command]) => !command.run).map(line).join('')}
    --root <folder>    read this folder instead of the current one
    --help

Today it starts nothing: it reads the two files and says what it found.
`;
export const WORK_HELP = help();

/** Gives the exit code. `cwd` and `hostname` are given by the caller, so tests choose them. */
export async function workMain(args, { print, complain, cwd, hostname }) {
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
  if (!command.run) {
    await complain(`runline work ${name} is not built yet: it comes with group ${command.group} of the plan (openspec/changes/runline-work/tasks.md).\nNothing was started.\n`);
    return 1;
  }
  return command.run(rest, { print, complain, cwd, hostname });
}
