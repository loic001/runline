// `runline work check`: reads .runline/work.yaml and .runline/fleet.yaml of a folder,
// prints every problem of both, or what was read and what would be done. It only reads.

import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { FLEET_FILE, HOSTS_FILE, OLD_FORMAT, readFleet } from '../hosts/config.js';
import { WORK_FILE, describeFleet, describePlan, describeProblems, describeWork, formatProblem, readWork } from './core/index.js';

export const CHECK_HELP = `runline work check: read ${WORK_FILE} and ${FLEET_FILE}, start nothing.

  runline work check
    --root <folder>    read this folder instead of the current one

It prints every problem of both files at once, each with its file, its line and its key,
or what was read, the defaults applied and what would be done. It ends with 0 only when
both files are valid.
`;

const LONGEST = 1024 * 1024;

/** `{ text }`, or `{ missing: true }`, or `{ problem }` with words for the person. */
async function textOf(root, file) {
  try {
    const text = await readFile(join(root, file), 'utf8');
    return text.length > LONGEST ? { problem: `${file} is too long to be a config file` } : { text };
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return { missing: true };
    return { problem: `${file} cannot be read (${error.code ?? 'unknown error'})` };
  }
}

/** Reads both files of `root`. Gives, for each, `{ value, defaults, problems }`, the problems as lines. */
export async function readBoth(root) {
  const [work, fleet, old] = await Promise.all([textOf(root, WORK_FILE), textOf(root, FLEET_FILE), textOf(root, HOSTS_FILE)]);
  const absent = (file, more) => `${file} does not exist: ${more ?? '`runline work init` writes it'}`;
  const one = (found, file, read, more) => {
    if (found.missing) return { value: null, defaults: [], problems: [absent(file, more)] };
    if (found.problem) return { value: null, defaults: [], problems: [found.problem] };
    const { work: w, fleet: f, defaults, problems } = read(found.text);
    return { value: w ?? f ?? null, defaults, problems: problems.map(formatProblem) };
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
    options = parseArgs({ args, options: { root: { type: 'string' }, help: { type: 'boolean', short: 'h', default: false } } }).values;
    if (options.root === '') throw new Error('--root needs a path');
  } catch (error) {
    await complain(`${error.message}\nTry runline work check --help\n`);
    return 2;
  }
  if (options.help) {
    await print(CHECK_HELP);
    return 0;
  }
  const { work, fleet } = await readBoth(resolve(cwd, options.root ?? '.'));
  const said = [
    ...(work.value ? [describeWork(work.value, work.defaults, WORK_FILE)] : []),
    ...(fleet.value ? [describeFleet(fleet.value, fleet.defaults, FLEET_FILE)] : []),
  ];
  const problems = [...work.problems, ...fleet.problems];
  if (!problems.length) said.push(describePlan(work.value, fleet.value), ['Both files are valid. Nothing was started.']);
  if (said.length) await print(`${said.map((lines) => lines.join('\n')).join('\n\n')}\n`);
  if (!problems.length) return 0;
  await complain(`${problems.join('\n')}\n\n${describeProblems(work.problems.length, fleet.problems.length, WORK_FILE, FLEET_FILE)}\n`);
  return 1;
}
