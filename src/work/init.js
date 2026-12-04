// `runline work init`: writes .runline/work.yaml and .runline/fleet.yaml from what the
// folder holds: its OpenSpec changes, its test scripts, an old runline.hosts.json.
// It never writes over a file: each is created only when nothing has its name.

import { lstat, mkdir, readdir, stat, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { FLEET_FILE, HOSTS_FILE, aloneHosts, readFleet, readHosts } from '../hosts/config.js';
import { isRegular, readCapped, why } from '../hosts/read.js';
import { DEFAULT_RUNNER, RUNNERS, WORK_FILE, WORK_SHAPES, fleetYaml, printable, projectName, readWork, readyFleetYaml, sameFolder, shown, workYaml } from './core/index.js';
import { agentsOf } from './core/work-file.js';

export const INIT_HELP = `runline work init: write ${WORK_FILE} and ${FLEET_FILE}, every section commented.

  runline work init
    --root <folder>    write in this folder instead of the current one

It writes what it finds: the changes of openspec/changes that have a tasks.md, the test
scripts of package.json and of its workspaces, the machines of an old ${HOSTS_FILE}.
It never writes over a file: one that is there is left as it is, and it says so.
`;

const CHANGE = new RegExp(WORK_SHAPES.change, 'u');
const json = (path) => readCapped(path).then(JSON.parse).catch(() => null);
const folders = (path) => readdir(path, { withFileTypes: true }).then((entries) => entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort(), () => []);
const many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const script = (pack) => (pack !== null && typeof pack === 'object' && pack.scripts !== null && typeof pack.scripts === 'object' && typeof pack.scripts.test === 'string');

// What init writes, the reader must take: each thing found is first written alone and read back.
const SMALLEST = { project: 'atlas', changes: [], full: 'npm test', folders: [] };
const taken = (found) => readWork(workYaml({ ...SMALLEST, ...found })).problems.length === 0;
/** Names for a note: the plain ones by their name, the others counted. */
function namesOf(names) {
  const plain = names.map(shown).filter(Boolean);
  const rest = names.length - plain.length;
  return [...plain, ...(rest ? [`${plain.length ? 'and ' : ''}${rest} that ${rest === 1 ? 'is not a plain name' : 'are not plain names'}`] : [])].join(', ');
}

/** What the folder holds for a work file, and what to tell of it. */
async function findWork(root) {
  const notes = [];
  const changes = [];
  for (const name of await folders(join(root, 'openspec/changes'))) {
    // a change has a tasks.md: whether it is there is asked, the file is not read
    if (name === 'archive' || !(await isRegular(join(root, 'openspec/changes', name, 'tasks.md')))) continue;
    if (CHANGE.test(name) && taken({ changes: [name] })) changes.push(name);
    else notes.push(`openspec/changes/${shown(name) ?? '(a folder)'} is left out: its name is not lower case letters, digits and dashes.`);
  }
  if (!changes.length) notes.push('No change with a tasks.md was found in openspec/changes: list them under run.');
  const pack = await json(join(root, 'package.json'));
  const full = script(pack) ? 'npm test' : null;
  if (!full) notes.push('No test script was found in package.json: write tests.full, the file is refused without it.');
  const listed = Array.isArray(pack?.workspaces) ? pack.workspaces : Array.isArray(pack?.workspaces?.packages) ? pack.workspaces.packages : [];
  // one key a folder, however often and however it is written
  const spaces = new Set();
  for (const space of listed.filter((one) => typeof one === 'string' && one.length <= 512)) {
    const inside = space.endsWith('/*') ? (await folders(join(root, space.slice(0, -2)))).map((name) => `${space.slice(0, -2)}/${name}`) : [space];
    for (const folder of inside) spaces.add(sameFolder(folder));
  }
  const suites = [];
  const refused = [];
  for (const folder of spaces) {
    if (!script(await json(join(root, folder, 'package.json')))) continue;
    const suite = [folder, `npm test -w ${folder}`];
    if (taken({ folders: [suite] })) suites.push(suite);
    else refused.push(folder);
  }
  if (refused.length) notes.push(`${many(refused.length, 'workspace')} ${refused.length === 1 ? 'is' : 'are'} left out: the reader would refuse ${refused.length === 1 ? 'it as a key' : 'them as keys'} of tests.folders (${namesOf(refused)}).`);
  const named = typeof pack?.name === 'string' && pack.name !== '';
  if (pack !== null && typeof pack === 'object' && 'name' in pack && !named) notes.unshift('The name in package.json is not a word: the name of the folder is taken.');
  const project = projectName(named ? pack.name : basename(root));
  return { project: taken({ project }) ? project : 'project', changes, full, folders: suites, notes };
}

/** The runners other than the default the work file of this folder declares agents of, which need an account; none without one. */
async function otherRunners(root) {
  const text = await readCapped(join(root, WORK_FILE)).catch(() => null);
  const work = text === null ? null : readWork(text).work;
  if (!work) return [];
  return [...new Set(Object.values(agentsOf(work).use).map((agent) => agent.runner))].filter((runner) => runner !== DEFAULT_RUNNER && RUNNERS[runner].account);
}

/** The fleet file: the machines of an old runline.hosts.json, shown only, or this one ready to work. Throws with words. */
async function findFleet(root, hostname) {
  let text;
  try {
    text = await readCapped(join(root, HOSTS_FILE));
  } catch (error) {
    if (why(error)) throw new Error(why(error));
    if (error.code !== 'ENOENT') throw new Error(`it cannot be read (${error.code ?? 'unknown error'})`);
    const [here] = aloneHosts(hostname);
    const runners = await otherRunners(root);
    const on = runners.length ? `the accounts main and ${runners.map((runner) => `${runner} (runner ${runner})`).join(' and ')}` : 'the account main';
    return { text: readyFleetYaml({ ...here, runners }), said: `this machine alone, ${here.name}, the coordinator, 2 agents at once on ${on}.`, notes: ['Then runline work local runs the work here, with no ssh.'] };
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
  const mine = read.filter((machine) => listed.includes(machine.name));
  // a name the old reader took and the new one refuses (constructor) is left out, and said
  const machines = mine.filter((machine) => readFleet(fleetYaml({ machines: [machine] })).problems.length === 0);
  const refused = mine.filter((machine) => !machines.includes(machine)).map((machine) => machine.name);
  if (!machines.length) throw new Error('none of its machines has a name the reader takes');
  return {
    text: fleetYaml({ machines }),
    said: `${many(machines.length, 'machine')} converted from ${HOSTS_FILE} (${machines.map((machine) => machine.name).join(', ')}).`,
    notes: [
      ...(refused.length ? [`${many(refused.length, 'machine')} ${refused.length === 1 ? 'is' : 'are'} left out: the reader would refuse ${refused.length === 1 ? 'its name' : 'their names'} (${namesOf(refused)}).`] : []),
      'None has slots: they are shown, and given no work until you write coordinator, accounts and slots.',
      ...machines.filter((machine) => !machine.local && machine.every !== 15).map((machine) => `${machine.name} was read every ${machine.every} seconds: fleet.yaml reads every machine every 15 seconds.`),
      `${HOSTS_FILE} is no longer read now that ${FLEET_FILE} is there: remove it when you are sure.`,
    ],
  };
}

/** Creates the file, or tells that something has its name. Never writes over, never through a link. */
async function create(root, file, text) {
  try {
    await mkdir(join(root, '.runline'), { recursive: true });
  } catch (error) {
    throw new Error(`.runline cannot be created in this folder (${error.code ?? 'unknown error'}): nothing was written.`);
  }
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
      if (await lstat(join(root, FLEET_FILE)).then(() => true, () => false)) out.push(there(FLEET_FILE));
      else {
        code = 1;
        await complain(printable(`${FLEET_FILE} is not written: ${HOSTS_FILE} cannot be converted (${error.message}). Correct it or remove it, then run init again.`) + '\n');
      }
    }
    if (fleet && (await create(root, FLEET_FILE, fleet.text))) {
      wrote += 1;
      out.push(`Wrote ${FLEET_FILE}: ${fleet.said}`, ...fleet.notes.map((note) => `  ${note}`));
    } else if (fleet) out.push(there(FLEET_FILE));
  } catch (error) {
    await complain(`${printable(error.message)}\n`);
    return 1;
  }
  out.push(wrote ? 'Then: runline work check' : 'Nothing was written.');
  await print(`${out.map(printable).join('\n')}\n`);
  return code;
}
