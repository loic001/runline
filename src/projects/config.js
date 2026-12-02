// Which projects to show. A project is an OpenSpec store (`openspec store list`) or a
// folder; `runline.projects.json` (or `--projects <file>`) lists them, with the folders
// where their code lives. Without that file: the folder runline runs in, as before.
//
//   {
//     "stores": "all",                                   or ["crm", "acme"]
//     "projects": [
//       { "id": "crm", "code": ["~/projects/crm-app"] },  a store, and its code
//       { "id": "runline", "path": "~/projects/runline" } a folder with openspec/
//     ],
//     "people": ["JB", "Dali"]                            tasks naming them wait for a person
//   }

import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { readText } from '../adapters/lib/files.js';
import { run } from '../adapters/lib/run.js';
import { isProject } from '../core/schema.js';

export const PROJECTS_FILE = 'runline.projects.json';

/** `[{ id, root }]` of `openspec store list --json`; null when the answer is not that. */
export function parseStoreList(text) {
  let stores;
  try {
    stores = JSON.parse(text).stores;
  } catch {
    return null;
  }
  if (!Array.isArray(stores)) return null;
  return stores.filter((s) => typeof s?.id === 'string' && typeof s.root === 'string' && isAbsolute(s.root)).map(({ id, root }) => ({ id, root }));
}

/** The registry of the openspec command, `stores/registry.yaml`: only the fields it needs. */
export function parseRegistry(text) {
  const stores = [];
  let inside = false;
  let id = null;
  for (const line of text.split(/\r?\n/)) {
    if (/^\S/.test(line)) inside = /^stores:\s*$/.test(line);
    else if (inside) {
      const name = line.match(/^ {2}([\w.-]+):\s*$/);
      const path = line.match(/^\s+local_path:\s*['"]?(\/[^'"]*?)['"]?\s*$/);
      if (name) id = name[1];
      else if (path && id) stores.push({ id, root: path[1] });
    }
  }
  return stores;
}

/**
 * The stores registered on this machine. The command first (no shell, its own arguments,
 * a time limit, no telemetry); without it, its registry file; else none.
 */
export async function listStores({ home = homedir(), env = process.env, signal, runner = run } = {}) {
  try {
    const out = await runner('openspec', ['store', 'list', '--json'], { cwd: home, signal, timeout: 10_000, env: { OPENSPEC_TELEMETRY: '0', DO_NOT_TRACK: '1' } });
    const stores = out === null ? null : parseStoreList(out);
    if (stores) return { stores, from: 'openspec store list' };
  } catch {
    signal?.throwIfAborted();
  }
  const data = env.XDG_DATA_HOME || join(home, '.local', 'share');
  const text = await readText(join(data, 'openspec', 'stores', 'registry.yaml')).catch(() => null);
  return text === null ? { stores: [], from: null } : { stores: parseRegistry(text), from: 'the openspec registry' };
}

const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24);

/**
 * Reads the projects. `file`: given by `--projects`, else `runline.projects.json` in `root`
 * when it is there. Gives null without a file, else `{ projects: [{ id, label, folders }], people, problems }`.
 * Throws with a message for the person when the file is wrong.
 */
export async function readProjects({ root, file = null, home = homedir(), stores = listStores, signal } = {}) {
  const path = file ? resolve(root, file) : join(root, PROJECTS_FILE);
  const text = await readText(path).catch(() => null);
  if (text === null) {
    if (file) throw new Error(`${file} cannot be read`);
    return null;
  }
  let config;
  try {
    config = JSON.parse(text);
  } catch {
    throw new Error(`${basename(path)} is not JSON`);
  }
  if (typeof config !== 'object' || config === null || Array.isArray(config)) throw new Error(`${basename(path)} must hold an object`);
  const listed = config.projects ?? [];
  if (!Array.isArray(listed)) throw new Error('"projects" must be a list');
  const wanted = config.stores ?? null;
  if (wanted !== null && wanted !== 'all' && !(Array.isArray(wanted) && wanted.every((s) => typeof s === 'string'))) throw new Error('"stores" must be "all" or a list of names');
  const people = Array.isArray(config.people) ? config.people.filter((p) => typeof p === 'string' && p.trim()).map((p) => p.trim()) : [];

  const here = dirname(path);
  const place = (p) => resolve(here, p.replace(/^~(?=$|\/)/, home));
  const problems = [];
  const asksStores = wanted !== null || listed.some((p) => p && !p.path);
  const { stores: known, from } = asksStores ? await stores({ home, signal }) : { stores: [], from: null };
  const storeOf = new Map(known.map((s) => [s.id, s.root]));

  const projects = new Map();
  const owner = new Map(); // folder -> the project it was given to first
  // A folder read by two projects would show each of its agents twice: the first keeps it.
  const add = (id, folders) => {
    const project = projects.get(id) ?? { id, label: id, folders: [] };
    for (const f of folders.map((folder) => resolve(folder))) {
      const first = owner.get(f) ?? id;
      if (first !== id) problems.push(`${f} is already in ${first}: left out of ${id}`);
      else if (!project.folders.includes(f)) project.folders.push(f);
      owner.set(f, first);
    }
    if (project.folders.length) projects.set(id, project);
  };
  for (const name of wanted === 'all' ? [...storeOf.keys()] : wanted ?? []) {
    if (storeOf.has(name)) add(slug(name), [storeOf.get(name)]);
    else problems.push(`${name} is not a registered OpenSpec store`);
  }
  for (const entry of listed) {
    if (typeof entry !== 'object' || entry === null) throw new Error('each project must be an object');
    const code = entry.code ?? [];
    if (!Array.isArray(code) || !code.every((c) => typeof c === 'string')) throw new Error('"code" must be a list of folders');
    if (entry.path !== undefined && typeof entry.path !== 'string') throw new Error('"path" must be a folder');
    const id = typeof entry.id === 'string' ? slug(entry.id) : entry.path ? slug(basename(place(entry.path))) : '';
    if (!isProject(id)) throw new Error(`a project needs an id of letters and digits: ${JSON.stringify(entry.id ?? entry.path ?? null)}`);
    const main = entry.path ? place(entry.path) : storeOf.get(entry.id);
    if (!main) {
      problems.push(`${entry.id} is not a registered OpenSpec store${from ? '' : ' (no openspec command, no registry)'}`);
      continue;
    }
    add(id, [main, ...code.map(place)]);
  }
  return { projects: [...projects.values()], people, problems };
}
