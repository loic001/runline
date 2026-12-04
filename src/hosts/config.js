// The machines to show: .runline/fleet.yaml, or the older runline.hosts.json, or this
// machine alone. What is written there ends up in an ssh command, which the other
// machine reads with its shell: only plain names and paths are taken.

import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { readCapped, unreadable, why as whyNot } from './read.js';
import { DEFAULT_RUNNER, RUNNERS, UNITS, WORK_SHAPES, formatProblem, named, nearest, open, printable } from '../work/core/index.js';

export const HOSTS_FILE = 'runline.hosts.json';
export const FLEET_FILE = '.runline/fleet.yaml';
/** Said wherever the old file is read. */
export const OLD_FORMAT = `${HOSTS_FILE} is the old format of the machines file: it is still read, and no work is placed from it. \`runline work init\` converts it to ${FLEET_FILE}.`;
/** Said of an old file given by --hosts: init converts runline.hosts.json, not this one. */
const oldGiven = (file) => `${printable(file)} is in the old format of the machines file: it is still read, and no work is placed from it.`;
const STOPPED = 'The page shows this machine alone. No work is placed, and `runline work` stops, until the file is read.';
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
  return withHere(hosts, hostname);
}

/** The machine where runline runs is always in the list. Throws with words when no name is left for it. */
function withHere(hosts, hostname) {
  if (hosts.some((h) => h.local)) return hosts;
  const here = aloneHosts(hostname)[0];
  const taken = (name) => hosts.some((h) => h.name === name);
  if (taken(here.name) && taken('here')) throw new Error(`machines are named ${here.name}, as this machine, and here: no name is left for this machine. Write local: true on the one that is this machine, or rename one.`);
  return [{ ...here, name: taken(here.name) ? 'here' : here.name }, ...hosts];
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

// .runline/fleet.yaml: where work may run. The coordinator, the release machine, the accounts as labels, and
// per machine how to reach it, its account, its slots, its limits and when it may work.
// It names no project, so one fleet serves many.

const INSIDE = '(?!.*(?:^|/)\\.\\.(?:/|$))'; // no .. in a path
/** The shapes of the words of the file. The same sources are in schemas/fleet.schema.json. */
export const FLEET_SHAPES = {
  name: `^(?!.*${SEPARATOR})${NAME.source.slice(1)}`,
  ssh: SSH.source,
  path: `^${INSIDE}${PATH.source.slice(1)}`,
  node: `^${INSIDE}${NODE.source.slice(1)}`,
  account: '^[a-z][a-z0-9-]{0,23}$',
  person: WORK_SHAPES.person, // `owner`: a name written as in a project's people
};
export const ACCOUNT_KINDS = ['subscription', 'api-key'];
/** The runners an account may belong to: those that need one (a script runs no model). */
export const ACCOUNT_RUNNERS = Object.keys(RUNNERS).filter((runner) => RUNNERS[runner].account);
export const ONLY = ['on-power', 'awake'];
const P = Object.fromEntries(Object.entries(FLEET_SHAPES).map(([name, source]) => [name, new RegExp(source, 'u')]));

const TOP = ['version', 'coordinator', 'release', 'owner', 'accounts', 'machines'];
const MACHINE = ['local', 'ssh', 'root', 'runline', 'node', 'account', 'slots', 'limits', 'only'];
const IN_WORK = 'a project is named in its own .runline/work.yaml: the fleet file names none, so one fleet serves many projects';
const ELSEWHERE = Object.fromEntries(['project', 'projects', 'integration', 'run', 'changes', 'people', 'tests', 'owners', 'numbered', 'agents', 'guard'].map((key) => [key, IN_WORK]));
const TAKES = {
  name: 'the name of a machine: a to z, digits and single dashes, 16 characters at most, beginning with a letter',
  ssh: 'user@host or a host: letters, digits, dots, dashes, no space, quote or shell character',
  root: 'an absolute path of letters, digits, dots, dashes and slashes',
  runline: 'the absolute path of bin/runline.js there, letters, digits, dots, dashes and slashes',
  node: 'node, or an absolute path to it',
  account: 'the label of an account: lower case letters, digits and dashes, 24 at most. The login stays on the machine',
  slots: 'a whole number of agents at once, 0 to 256',
  owner: 'the name of a person, written as in the people of a work file',
};

/**
 * Reads the text of a fleet file. Gives `{ fleet, defaults, problems }`, as `readWork` does:
 * `fleet` is null when there is any problem, and every problem is given.
 * A machine carries `work`: false without slots, and then it is shown and never given work.
 */
export function readFleet(text, { file = FLEET_FILE } = {}) {
  const s = open(text, file, { known: TOP, required: ['machines'], elsewhere: ELSEWHERE });
  const { top } = s;
  if (!top) return { fleet: null, defaults: [], problems: s.done(null).problems };
  const defaults = [];
  const byDefault = (key, value) => defaults.push({ key, value });

  let before = s.count();
  const accounts = Object.create(null);
  if (!top.has('accounts')) byDefault('accounts', 'none: no machine can be given work without one');
  for (const entry of s.free(top.get('accounts'), 'accounts', P.account, 'a label of lower case letters, digits and dashes, 24 at most: the login stays on the machine', 'a map of accounts by their label') ?? []) {
    const key = named('accounts', entry.key);
    const kinds = ACCOUNT_KINDS.join(' or ');
    if (entry.value.kind !== 'map') {
      const kind = s.oneOf(entry.value, key, ACCOUNT_KINDS, kinds);
      if (kind) accounts[entry.key] = { kind, monthlyCap: null };
      continue;
    }
    const fields = s.map(entry.value, key, entry.line, { known: ['kind', 'monthlyCap', 'runner'], required: ['kind'] });
    const kind = s.oneOf(fields.get('kind'), `${key}.kind`, ACCOUNT_KINDS, kinds);
    // runner: written only when the file writes it; Claude's by default (accountsOf)
    const runner = fields.has('runner') ? s.oneOf(fields.get('runner'), `${key}.runner`, ACCOUNT_RUNNERS, `${ACCOUNT_RUNNERS.slice(0, -1).join(', ')} or ${ACCOUNT_RUNNERS.at(-1)}`) : undefined;
    const capped = fields.has('monthlyCap') && kind === 'subscription';
    if (capped) s.say(fields.line('monthlyCap'), `${key}.monthlyCap`, 'goes with kind: api-key: a subscription has no cap to write');
    const monthlyCap = fields.has('monthlyCap') && !capped ? s.unit(fields.get('monthlyCap'), `${key}.monthlyCap`, 'money') : null;
    if (kind) accounts[entry.key] = { kind, monthlyCap: monthlyCap ?? null, ...(runner && { runner }) };
  }
  const accountsRead = s.count() === before;

  before = s.count();
  const machines = [];
  const entries = s.free(top.get('machines'), 'machines', P.name, 'a name: a to z, digits and single dashes, 16 characters at most, beginning with a letter', 'a map of machines by their name');
  if (entries && !entries.length && s.count() === before) s.say(top.line('machines'), 'machines', 'lists no machine');
  if (entries && entries.length > MOST) s.say(top.line('machines'), 'machines', `lists ${entries.length} machines, ${MOST} at most`);
  let firstLocal = null;
  // beyond the most that are read, the rest is not looked at
  for (const entry of (entries ?? []).slice(0, MOST + 1)) {
    const key = named('machines', entry.key);
    const fields = s.map(entry.value, key, entry.line, { known: MACHINE, elsewhere: { ...ELSEWHERE, name: 'the name of a machine is its key, written once' } });
    if (!fields) continue;
    const local = fields.has('local') ? s.truth(fields.get('local'), `${key}.local`, 'true or false') : false;
    const machine = { name: entry.key, local: local === true, ssh: null, root: null, runline: null, node: null, line: entry.line };
    if (local === true) {
      for (const name of ['ssh', 'root', 'runline', 'node']) if (fields.has(name)) s.say(fields.line(name), `${key}.${name}`, `a local machine is read here, without ${name}`);
    } else if (local === false) {
      for (const [name, how] of [['ssh', 'how to reach the machine, as dev@10.0.0.11'], ['root', 'the folder to read there, as /srv/atlas']]) {
        if (fields.has(name)) machine[name] = s.words(fields.get(name), `${key}.${name}`, name === 'ssh' ? P.ssh : P.path, TAKES[name]);
        else s.say(entry.line, `${key}.${name}`, `is missing: ${how}`);
      }
      if (fields.has('runline')) machine.runline = s.words(fields.get('runline'), `${key}.runline`, P.path, TAKES.runline);
      else {
        byDefault(`${key}.runline`, 'the runline command of that machine');
        if (fields.has('node')) s.say(fields.line('node'), `${key}.runline`, 'is missing: node goes with runline, the path of bin/runline.js there');
      }
      machine.node = fields.has('node') ? s.words(fields.get('node'), `${key}.node`, P.node, TAKES.node) : 'node';
    }
    // account: one label, or a list of labels, one per runner; `account` is the first, `accounts` the list when written so
    const labels = [];
    if (fields.get('account')?.kind === 'list') {
      const listed = s.wordList(fields.get('account'), `${key}.account`, 'a label, or a list of labels, one per runner', P.account, TAKES.account) ?? [];
      if (!fields.get('account').items.length) s.say(fields.line('account'), `${key}.account`, 'lists no account: write the label of one at least');
      labels.push(...listed);
      machine.accounts = listed.map((one) => one.value);
    } else if (fields.has('account')) {
      const one = s.words(fields.get('account'), `${key}.account`, P.account, TAKES.account);
      if (one !== undefined) labels.push({ value: one, line: fields.line('account'), key: `${key}.account` });
    }
    machine.account = labels[0]?.value ?? null;
    const held = new Map(); // runner -> the label of this machine that holds it
    for (const { value, line, key: where } of labels) {
      if (!accountsRead) continue;
      if (!Object.hasOwn(accounts, value)) {
        const near = nearest(value, Object.keys(accounts));
        s.say(line, where, `is not an account of this file${near ? `, did you mean ${near}?` : ''}`, near);
        continue;
      }
      const runner = accounts[value].runner ?? DEFAULT_RUNNER;
      if (held.has(runner)) s.say(line, where, `is a second account of runner ${runner} on this machine: ${held.get(runner)} is its account of ${runner}`);
      else held.set(runner, value);
    }
    machine.slots = fields.has('slots') ? s.number(fields.get('slots'), `${key}.slots`, { least: 0, most: 256 }, TAKES.slots) ?? null : null;
    // slots: 0 takes no work, and needs no account
    const none = fields.get('slots')?.kind === 'scalar' && fields.get('slots').value === 0;
    if (fields.has('slots') && !none && !fields.has('account')) s.say(fields.line('slots'), `${key}.account`, 'is missing: a machine with slots names its account');
    if (!fields.has('slots')) byDefault(`${key}.slots`, 'none: shown on the page, never given work');
    machine.work = Number(machine.slots) > 0;
    machine.limits = { load: null, freeMemory: null, freeDisk: null };
    const limits = fields.has('limits') ? s.map(fields.get('limits'), `${key}.limits`, fields.line('limits'), { known: ['load', 'freeMemory', 'freeDisk'] }) : null;
    if (limits?.has('load')) machine.limits.load = s.number(limits.get('load'), `${key}.limits.load`, { least: Number.MIN_VALUE, most: 1024, whole: false }, 'a load, as 28: a number above 0, without a unit') ?? null;
    if (limits?.has('freeMemory')) machine.limits.freeMemory = s.unit(limits.get('freeMemory'), `${key}.limits.freeMemory`, 'memory') ?? null;
    if (limits?.has('freeDisk')) machine.limits.freeDisk = s.unit(limits.get('freeDisk'), `${key}.limits.freeDisk`, 'share') ?? null;
    if (!fields.has('limits') && machine.work) byDefault(`${key}.limits`, 'none written');
    machine.only = [];
    (fields.has('only') ? s.list(fields.get('only'), `${key}.only`, `a list of ${ONLY.join(', ')}`) ?? [] : []).forEach((item, i) => {
      const when = s.oneOf(item, `${key}.only[${i + 1}]`, ONLY, ONLY.join(' or '));
      if (when && machine.only.includes(when)) s.say(item.line, `${key}.only[${i + 1}]`, 'is written twice');
      else if (when) machine.only.push(when);
    });
    if (!fields.has('only') && machine.work) byDefault(`${key}.only`, 'always: it may work whenever it answers');
    if (machine.local && firstLocal) s.say(fields.line('local'), `${key}.local`, `only one machine can be local, ${firstLocal} already is`);
    else if (machine.local) firstLocal = machine.name;
    machines.push(machine);
  }
  const machinesRead = s.count() === before;

  let coordinator = null;
  if (!top.has('coordinator')) defaults.unshift({ key: 'coordinator', value: 'none: no work is placed until a machine is named coordinator' });
  else {
    coordinator = s.words(top.get('coordinator'), 'coordinator', P.name, TAKES.name) ?? null;
    if (coordinator && machinesRead && entries && !machines.some((m) => m.name === coordinator)) {
      const near = nearest(coordinator, machines.map((m) => m.name));
      s.say(top.line('coordinator'), 'coordinator', `is not a machine of this file${near ? `, did you mean ${near}?` : ''}`, near);
    }
  }

  // release: the machine that runs the deploy and check commands of the stages; the coordinator by default
  let release = coordinator;
  if (top.has('release')) {
    release = s.words(top.get('release'), 'release', P.name, TAKES.name) ?? null;
    if (release && machinesRead && entries && !machines.some((m) => m.name === release)) {
      const near = nearest(release, machines.map((m) => m.name));
      s.say(top.line('release'), 'release', `is not a machine of this file${near ? `, did you mean ${near}?` : ''}`, near);
    }
  }

  // owner: the person who repairs a broken stage of a project that names no people
  const owner = top.has('owner') ? s.words(top.get('owner'), 'owner', P.person, TAKES.owner) ?? null : null;

  const fleet = {
    version: 1, coordinator, release, owner, accounts,
    machines: machines.map(({ name, local, ssh, root, runline, node, account, accounts: list, slots, work, limits, only }) => ({ name, local, ssh, root, runline, node, account, ...(list && { accounts: list }), slots, work, limits, only })),
  };
  const { value, problems } = s.done(fleet);
  return { fleet: value, defaults: value ? defaults : [], problems };
}

/**
 * The account of each runner a machine holds, by runner: an account without `runner` is Claude's.
 * The one place that knows that default.
 * @param {{ accounts: Record<string, { runner?: string }> }} fleet
 * @param {{ account: string | null, accounts?: string[] }} machine
 * @returns {Partial<Record<import('../work/core/types.js').RunnerName, string>>}
 */
export function accountsOf(fleet, machine) {
  const labels = machine.accounts ?? (machine.account ? [machine.account] : []);
  return Object.fromEntries(labels.filter((label) => Object.hasOwn(fleet.accounts, label)).map((label) => [fleet.accounts[label].runner ?? DEFAULT_RUNNER, label]));
}

/** The machines of a fleet as the page reads them: the list `readHosts` gives. */
export function fleetHosts(fleet, hostname) {
  return withHere(fleet.machines.map(({ name, local, ssh, root, runline, node }) => (local
    ? { name, local: true }
    : { name, local: false, ssh, root, ...(runline && { runline }), node, every: EVERY })), hostname);
}

/**
 * `file`: given by --hosts, which must then exist. Else .runline/fleet.yaml in `root`, else
 * runline.hosts.json there, the old format, if any.
 * Gives `{ hosts, file }`; `file` is null for this machine alone. With `fleet` when fleet.yaml
 * was read; with `old`, words for the person, when an old file was; with `problems`, words
 * too, when fleet.yaml is there and refused: the page then shows this machine alone, and
 * the old file is never read in its place.
 */
export async function loadHosts({ root, file = null, hostname }) {
  if (!file) {
    const fleetPath = join(root, FLEET_FILE);
    let yaml = null;
    let why = null;
    try {
      yaml = await readCapped(fleetPath);
    } catch (error) {
      if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') why = [unreadable(fleetPath, error)];
    }
    if (yaml !== null) {
      const { fleet, problems } = readFleet(yaml, { file: fleetPath });
      try {
        if (fleet) return { hosts: fleetHosts(fleet, hostname), file: fleetPath, fleet };
        why = [`${fleetPath} is refused, ${problems.length} problem${problems.length === 1 ? '' : 's'}:`, ...problems.map(formatProblem)];
      } catch (error) {
        why = [`${fleetPath}: ${error.message}`];
      }
    }
    if (why) {
      // whether the old file is there is asked of its name: it is not opened
      const beside = await lstat(join(root, HOSTS_FILE)).then(() => ` ${HOSTS_FILE} beside it is not read in its place.`, () => '');
      return { hosts: aloneHosts(hostname), file: fleetPath, problems: [...why, '', `${STOPPED}${beside}`].map(printable).join('\n') };
    }
  }
  const path = file ?? join(root, HOSTS_FILE);
  let text;
  try {
    text = await readCapped(path);
  } catch (error) {
    if (!file && error.code === 'ENOENT') return { hosts: aloneHosts(hostname), file: null };
    if (whyNot(error)) throw new Error(printable(unreadable(path, error)));
    throw new Error(`${file ? '--hosts' : HOSTS_FILE} cannot be read (${error.code ?? 'unknown error'})`);
  }
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error(`${printable(path)} is not JSON`);
  }
  try {
    return { hosts: readHosts(raw, hostname), file: path, old: file ? oldGiven(file) : OLD_FORMAT };
  } catch (error) {
    throw new Error(printable(`${path}: ${error.message}`));
  }
}
