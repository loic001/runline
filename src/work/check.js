// `runline work check`: reads .runline/work.yaml and .runline/fleet.yaml of a folder,
// prints every problem of both, or what was read and what would be done. It only reads.

import { lstat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { git } from '../adapters/lib/run.js';
import { FLEET_FILE, HOSTS_FILE, OLD_FORMAT, readFleet } from '../hosts/config.js';
import { readCapped, unreadable } from '../hosts/read.js';
import { releaseElsewhere } from './core/report.js';
import { WORK_FILE, describeFleet, describePlan, describeProblems, describeTouching, describeWork, formatProblem, readWork } from './core/index.js';

export const CHECK_HELP = `runline work check: read ${WORK_FILE} and ${FLEET_FILE}, start nothing.

  runline work check
    --root <folder>    read this folder instead of the current one
    --project <folder> read ${WORK_FILE} and the plans there, ${FLEET_FILE} in the root:
                       a fleet folder with its projects beside it, as runline work coordinator --project

It prints every problem of both files at once, each with its file, its line and its key,
or what was read, the defaults applied and what would be done. It ends with 0 only when
both files are valid.
`;

/** `{ text }`, or `{ missing: true }`, or `{ problem }` with words for the person. */
async function textOf(root, file) {
  try {
    return { text: await readCapped(join(root, file)) };
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return { missing: true };
    return { problem: unreadable(file, error) };
  }
}

/**
 * True when git tracks the fleet file in a repository that has a remote: the addresses of
 * the machines then go wherever it is pushed. Two questions that write nothing; without
 * git, or outside a repository, false.
 */
async function fleetGoesOut(root) {
  try {
    await git(root, ['ls-files', '--error-unmatch', '--', FLEET_FILE]);
    return (await git(root, ['remote'])).trim() !== '';
  } catch {
    return false;
  }
}
const GOES_OUT = `Note: ${FLEET_FILE} is tracked by git, and this repository has a remote: the addresses of your machines go wherever it is pushed.`;

/** The tasks.md of each change run lists, from the folder: its text, or null when it is not there or not read. */
async function tasksOf(root, work) {
  const read = await Promise.all(work.run.map(({ change }) => textOf(root, join('openspec/changes', change, 'tasks.md'))));
  return Object.fromEntries(work.run.map(({ change }, i) => [change, read[i].text ?? null]));
}

/** Reads both files of `root`. Gives, for each, `{ value, defaults, problems }`, the problems as lines. */
export async function readBoth(root, project = root) {
  // whether the old machines file is there is asked of its name: it is not opened
  const [work, fleet, old] = await Promise.all([textOf(project, WORK_FILE), textOf(root, FLEET_FILE), lstat(join(root, HOSTS_FILE)).then(() => ({}), () => ({ missing: true }))]);
  const absent = (file, more) => `${file} does not exist: ${more ?? '`runline work init` writes it'}`;
  const one = (found, file, read, more) => {
    if (found.missing) return { value: null, defaults: [], problems: [absent(file, more)], found: false };
    if (found.problem) return { value: null, defaults: [], problems: [found.problem], found: true };
    const { work: w, fleet: f, defaults, problems } = read(found.text);
    const elsewhere = f && releaseElsewhere(f);
    if (elsewhere) problems.push({ file, line: found.text.split('\n').findIndex((line) => /^release\s*:/.test(line)) + 1, key: 'release', message: elsewhere });
    return { value: (elsewhere ? null : w ?? f) ?? null, defaults, problems: problems.map(formatProblem), found: true };
  };
  return {
    work: one(work, WORK_FILE, readWork),
    fleet: one(fleet, FLEET_FILE, readFleet, old.missing ? undefined : OLD_FORMAT),
  };
}

/** Gives the exit code: 0 when both files are valid, 1 when not, 2 when the command is not understood. */
export async function check(args, { print, complain, cwd }) {
  let options;
  try {
    options = parseArgs({ args, options: { root: { type: 'string' }, project: { type: 'string' }, help: { type: 'boolean', short: 'h', default: false } } }).values;
    if (options.root === '') throw new Error('--root needs a path');
    if (options.project === '') throw new Error('--project needs a path');
  } catch (error) {
    await complain(`${error.message}\nTry runline work check --help\n`);
    return 2;
  }
  if (options.help) {
    await print(CHECK_HELP);
    return 0;
  }
  const root = resolve(cwd, options.root ?? '.');
  const project = options.project === undefined ? root : resolve(cwd, options.project);
  const { work, fleet } = await readBoth(root, project);
  const note = fleet.found && (await fleetGoesOut(root)) ? [GOES_OUT] : [];
  const said = [
    ...(work.value ? [describeWork(work.value, work.defaults, WORK_FILE)] : []),
    ...(fleet.value ? [describeFleet(fleet.value, fleet.defaults, FLEET_FILE)] : []),
  ];
  const problems = [...work.problems, ...fleet.problems];
  if (!problems.length) {
    const tasks = await tasksOf(project, work.value);
    const touching = describeTouching(work.value, tasks);
    said.push(describePlan(work.value, fleet.value, tasks), ...(touching.length ? [touching] : []), ...(note.length ? [note] : []), ['Both files are valid. Nothing was started.']);
  }
  if (said.length) await print(`${said.map((lines) => lines.join('\n')).join('\n\n')}\n`);
  if (!problems.length) return 0;
  await complain(`${problems.join('\n')}\n\n${[...note, describeProblems(work.problems.length, fleet.problems.length, WORK_FILE, FLEET_FILE)].join('\n\n')}\n`);
  return 1;
}
