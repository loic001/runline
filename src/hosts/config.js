// The machines to show: runline.hosts.json, or this machine alone.
// What is written there ends up in an ssh command, which the other machine reads
// with its shell: only plain names and paths are taken.

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export const HOSTS_FILE = 'runline.hosts.json';
export const SEPARATOR = '--'; // between a machine and the source of an id: forge--claude:x
const MOST = 32;
const EVERY = 15; // seconds between two readings of another machine
const FIELDS = ['name', 'local', 'ssh', 'root', 'runline', 'node', 'every'];

const NAME = /^[a-z][a-z0-9-]{0,15}$/;
const SSH = /^(?:[A-Za-z0-9._][A-Za-z0-9._-]{0,63}@)?(?:[A-Za-z0-9][A-Za-z0-9._-]{0,252}|\[[0-9A-Fa-f:.]{2,45}\])$/;
const PATH = /^\/[A-Za-z0-9._/-]{0,500}$/;
const NODE = /^(?:node|\/[A-Za-z0-9._/-]{0,500})$/;

/** A name for this machine, from its hostname. */
export function nameOf(hostname) {
  const name = String(hostname).toLowerCase().split('.')[0].replace(/[^a-z0-9-]+/g, '-').replace(/-{2,}/g, '-').replace(/^[^a-z]+/, '').slice(0, 16).replace(/-+$/, '');
  return name || 'this-machine';
}

/** This machine alone. */
export const aloneHosts = (hostname) => [{ name: nameOf(hostname), local: true }];

/** Throws with words for the person. Gives the list, the machine where runline runs always in it. */
export function readHosts(raw, hostname) {
  const list = Array.isArray(raw) ? raw : raw?.machines;
  if (!Array.isArray(list)) throw new Error('it must be a list of machines: [{ "name": "mac", "local": true }, ...]');
  if (!list.length) throw new Error('it lists no machine');
  if (list.length > MOST) throw new Error(`it lists ${list.length} machines, ${MOST} at most`);
  const hosts = list.map((entry, i) => readHost(entry, i));
  const names = hosts.map((h) => h.name);
  const twice = names.find((n, i) => names.indexOf(n) !== i);
  if (twice) throw new Error(`two machines are called ${twice}`);
  const locals = hosts.filter((h) => h.local);
  if (locals.length > 1) throw new Error(`only one machine can be local, not ${locals.map((h) => h.name).join(' and ')}`);
  if (locals.length) return hosts;
  const here = aloneHosts(hostname)[0];
  return [{ ...here, name: names.includes(here.name) ? 'here' : here.name }, ...hosts];
}

function readHost(entry, i) {
  const where = `machine ${i + 1}`;
  if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) throw new Error(`${where} is not an object`);
  const unknown = Object.keys(entry).find((key) => !FIELDS.includes(key));
  if (unknown) throw new Error(`${where} has a field ${JSON.stringify(unknown).slice(0, 40)} that runline does not know`);
  const { name, local = false, ssh, root, runline, node = 'node', every = EVERY } = entry;
  const check = (value, re, field, what) => {
    if (typeof value !== 'string' || !re.test(value) || value.split('/').includes('..')) {
      throw new Error(`${typeof name === 'string' && NAME.test(name) ? name : where}: ${field} ${what}`);
    }
  };
  check(name, NAME, 'name', 'takes a to z, digits and single dashes, 16 characters at most, beginning with a letter');
  if (name.includes(SEPARATOR)) throw new Error(`${name}: name cannot hold two dashes in a row`);
  if (typeof local !== 'boolean') throw new Error(`${name}: local is true or false`);
  if (local) {
    const extra = ['ssh', 'root', 'runline'].find((key) => key in entry);
    if (extra) throw new Error(`${name}: a local machine is read here, without ${extra}`);
    return { name, local: true };
  }
  check(ssh, SSH, 'ssh', 'takes user@host or a host: letters, digits, dots, dashes, no space, quote or shell character');
  check(root, PATH, 'root', 'is an absolute path of letters, digits, dots, dashes and slashes');
  check(runline, PATH, 'runline', 'is the absolute path of bin/runline.js there, letters, digits, dots, dashes and slashes');
  check(node, NODE, 'node', 'is node, or an absolute path to it');
  if (!Number.isInteger(every) || every < 5 || every > 3600) throw new Error(`${name}: every is a number of seconds, 5 to 3600`);
  return { name, local: false, ssh, root, runline, node, every };
}

/**
 * `file`: given by --hosts, which must then exist. Else runline.hosts.json in `root`, if any.
 * Gives `{ hosts, file }`; `file` is null for this machine alone.
 */
export async function loadHosts({ root, file = null, hostname }) {
  const path = file ?? join(root, HOSTS_FILE);
  let text;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    if (!file && error.code === 'ENOENT') return { hosts: aloneHosts(hostname), file: null };
    throw new Error(`${file ? '--hosts' : HOSTS_FILE} cannot be read (${error.code ?? 'unknown error'})`);
  }
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error(`${path} is not JSON`);
  }
  try {
    return { hosts: readHosts(raw, hostname), file: path };
  } catch (error) {
    throw new Error(`${path}: ${error.message}`);
  }
}
