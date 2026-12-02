// `runline work init`: writes .runline/work.yaml and .runline/fleet.yaml from what the
// folder holds: its OpenSpec changes, its test scripts, an old runline.hosts.json.
// It never writes over a file: each is created only when nothing has its name.

import { lstat, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { FLEET_FILE, HOSTS_FILE, aloneHosts, readHosts } from '../hosts/config.js';
import { readCapped } from '../hosts/read.js';
import { WORK_FILE, WORK_SHAPES, fleetYaml, projectName, workYaml } from './core/index.js';

export const INIT_HELP = `runline work init: write ${WORK_FILE} and ${FLEET_FILE}, every section commented.

  runline work init
    --root <folder>    write in this folder instead of the current one

It writes what it finds: the changes of openspec/changes that have a tasks.md, the test
scripts of package.json and of its workspaces, the machines of an old ${HOSTS_FILE}.
It never writes over a file: one that is there is left as it is, and it says so.
`;

const CHANGE = new RegExp(WORK_SHAPES.change, 'u');
const FOLDER = new RegExp(WORK_SHAPES.folder, 'u');
const json = (path) => readFile(path, 'utf8').then(JSON.parse).catch(() => null);
const folders = (path) => readdir(path, { withFileTypes: true }).then((entries) => entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort(), () => []);
const isFile = (path) => readFile(path).then(() => true, () => false);
const many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** What the folder holds for a work file, and what to tell of it. */
async function findWork(root) {
  const notes = [];
  const changes = [];
  for (const name of await folders(join(root, 'openspec/changes'))) {
    if (name === 'archive' || !(await isFile(join(root, 'openspec/changes', name, 'tasks.md')))) continue;
    if (CHANGE.test(name)) changes.push(name);
    else notes.push(`openspec/changes/${name.replace(/[^\x21-\x7e]/g, '?').slice(0, 60)} is left out: its name is not lower case letters, digits and dashes.`);
  }
  if (!changes.length) notes.push('No change with a tasks.md was found in openspec/changes: list them under run.');
  const pack = await json(join(root, 'package.json'));
  const full = typeof pack?.scripts?.test === 'string' ? 'npm test' : null;
  if (!full) notes.push('No test script was found in package.json: write tests.full, the file is refused without it.');
  const suites = [];
  const spaces = Array.isArray(pack?.workspaces) ? pack.workspaces : Array.isArray(pack?.workspaces?.packages) ? pack.workspaces.packages : [];
  for (const space of spaces.filter((s) => typeof s === 'string')) {
    const inside = space.endsWith('/*') ? (await folders(join(root, space.slice(0, -2)))).map((name) => `${space.slice(0, -2)}/${name}`) : [space];
    for (const folder of inside) {
      if (FOLDER.test(folder) && typeof (await json(join(root, folder, 'package.json')))?.scripts?.test === 'string') suites.push([folder, `npm test -w ${folder}`]);
    }
  }
  return { project: projectName(pack?.name ?? basename(root)), changes, full, folders: suites, notes };
}

/** The machines for a fleet file: those of an old runline.hosts.json, or this one. Throws with words. */
async function findFleet(root, hostname) {
  let text;
  try {
    text = await readCapped(join(root, HOSTS_FILE));
  } catch (error) {
    if (error.code === 'TOO_LONG') throw new Error('it is longer than 256 KB');
    if (error.code !== 'ENOENT') throw new Error(`it cannot be read (${error.code ?? 'unknown error'})`);
    const [here] = aloneHosts(hostname);
    return { machines: [here], said: `this machine alone, ${here.name}.`, notes: ['It has no slots: it is shown, and given no work until you write coordinator, accounts and slots.'] };
  }
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('it is not JSON');
  }
  // readHosts says in words what is wrong with the file, whatever its shape. It adds this
  // machine when none is local: the page does that again, it is not written.
  const read = readHosts(raw, hostname);
  const listed = (Array.isArray(raw) ? raw : raw.machines).map((entry) => entry.name);
  const machines = read.filter((machine) => listed.includes(machine.name));
  return {
    machines,
    said: `${many(machines.length, 'machine')} converted from ${HOSTS_FILE} (${machines.map((machine) => machine.name).join(', ')}).`,
    notes: [
      'None has slots: they are shown, and given no work until you write coordinator, accounts and slots.',
      ...machines.filter((machine) => !machine.local && machine.every !== 15).map((machine) => `${machine.name} was read every ${machine.every} seconds: fleet.yaml reads every machine every 15 seconds.`),
      `${HOSTS_FILE} is no longer read now that ${FLEET_FILE} is there: remove it when you are sure.`,
    ],
  };
}

/** Creates the file, or tells that something has its name. Never writes over, never through a link. */
async function create(root, file, text) {
  await mkdir(join(root, '.runline'), { recursive: true });
  try {
    await writeFile(join(root, file), text, { flag: 'wx', mode: 0o644 });
    return true;
  } catch (error) {
    if (error.code === 'EEXIST') return false;
    throw new Error(`${file} cannot be written (${error.code ?? 'unknown error'})`);
  }
}

/** Gives the exit code: 0, or 1 when a file could not be written, 2 when the command is not understood. */
export async function init(args, { print, complain, cwd, hostname }) {
  let options;
  try {
    options = parseArgs({ args, options: { root: { type: 'string' }, help: { type: 'boolean', short: 'h', default: false } } }).values;
    if (options.root === '') throw new Error('--root needs a path');
  } catch (error) {
    await complain(`${error.message}\nTry runline work init --help\n`);
    return 2;
  }
  if (options.help) {
    await print(INIT_HELP);
    return 0;
  }
  const root = resolve(cwd, options.root ?? '.');
  if (!(await stat(root).then((found) => found.isDirectory(), () => false))) {
    await complain(`${options.root === undefined ? 'This folder' : '--root'} is not a folder that exists: nothing was created.\nTry runline work init --help\n`);
    return 2;
  }
  // The two files go in a real folder .runline of this folder: never through a link, never over a file.
  const folder = await lstat(join(root, '.runline')).catch(() => null);
  if (folder && !folder.isDirectory()) {
    await complain(folder.isSymbolicLink() ? '.runline is a link: init does not write through a link. Nothing was written.\n'
      : '.runline is a file, and init writes its two files in a folder of that name: move it away. Nothing was written.\n');
    return 1;
  }
  const there = (file) => `${file} is already there: not written, nothing in it was changed.`;
  const out = [];
  let wrote = 0;
  let code = 0;
  try {
    const found = await findWork(root);
    if (await create(root, WORK_FILE, workYaml(found))) {
      wrote += 1;
      const run = found.changes.length ? `${many(found.changes.length, 'change')} to run (${found.changes.join(', ')})` : 'no change to run';
      out.push(`Wrote ${WORK_FILE}: project ${found.project}, ${run}, ${found.full ? `tests: ${found.full}` : 'no test command'}.`,
        '  integration is integ/main: write the branch where finished work is merged.', ...found.notes.map((note) => `  ${note}`));
    } else out.push(there(WORK_FILE));

    let fleet = null;
    try {
      fleet = await findFleet(root, hostname);
    } catch (error) {
      // Machines a person listed are not replaced by a guess.
      if (await isFile(join(root, FLEET_FILE))) out.push(there(FLEET_FILE));
      else {
        code = 1;
        await complain(`${FLEET_FILE} is not written: ${HOSTS_FILE} cannot be converted (${error.message}). Correct it or remove it, then run init again.\n`);
      }
    }
    if (fleet && (await create(root, FLEET_FILE, fleetYaml(fleet)))) {
      wrote += 1;
      out.push(`Wrote ${FLEET_FILE}: ${fleet.said}`, ...fleet.notes.map((note) => `  ${note}`));
    } else if (fleet) out.push(there(FLEET_FILE));
  } catch (error) {
    await complain(`${error.message}\n`);
    code = 1;
  }
  out.push(wrote ? 'Then: runline work check' : 'Nothing was written.');
  await print(`${out.join('\n')}\n`);
  return code;
}
