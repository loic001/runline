// .runline/work.yaml, in the repository of a project: what to build and under which rules.
// Eight sections, read top to bottom: what (run), who (people), how it is checked (tests),
// who touches what (owners, numbered), what agents are told (agents), what is enforced (guard),
// how finished work is merged (merge), and where merged work goes live (release). Only version, project, integration, run and
// tests.full are required.

import { named, open } from './shape.js';
import { nearest } from './words.js';
import { DEFAULT_RUNNER, EFFORTS, RUNNERS, RUNNER_NAMES, argvOf } from './runners.js';
import { FIXES_DEFAULT } from './types.js';

export const WORK_FILE = '.runline/work.yaml';

const SECTIONS = ['version', 'project', 'integration', 'run', 'people', 'tests', 'owners', 'numbered', 'agents', 'guard', 'merge', 'release'];
const IN_FLEET = 'machines go in .runline/fleet.yaml, which serves every project: the file of a project names none';
const ELSEWHERE = Object.fromEntries(['machines', 'machine', 'coordinator', 'accounts', 'account', 'fleet', 'hosts', 'ssh', 'slots', 'limits'].map((key) => [key, IN_FLEET]));

const INSIDE = '(?!.*(?:^|/)-)(?!.*(?:^|/)\\.\\.(?:/|$))'; // never out of the project by .., no part read as an option by a dash in front
const NUMBER = '(?:0|[1-9][0-9]{0,2})'; // one spelling: no zero in front
/** The shapes of the words of the file. The same sources are in schemas/work.schema.json. */
export const WORK_SHAPES = {
  project: '^[a-z][a-z0-9-]{0,23}$',
  // a stage names its branch env/<stage> and its rows in the state: no slash; `merges` is where the first one takes from
  stage: '^(?!merges$)[a-z][a-z0-9-]{0,23}$',
  // a branch by the rules of git: not HEAD, no .., no //, no part that begins with a dot or a dash or ends in .lock, no / or dot at the end
  branch: '^(?!HEAD$)(?!/)(?!.*(?:\\.\\.|//|\\.lock(?:/|$)|(?:^|/)[.-]))[A-Za-z0-9._/-]{0,99}[A-Za-z0-9_-]$',
  change: '^[a-z0-9][a-z0-9-]{0,63}$',
  task: `^${NUMBER}(?:\\.${NUMBER}){0,2}$`,
  wait: `^[a-z0-9][a-z0-9-]{0,63} ${NUMBER}(?:\\.${NUMBER}){0,2}$`,
  group: `^${NUMBER}(?:\\.${NUMBER})?$`,
  // one shape with ctl's --as: a name a forced command carries, with no space, no quote, no letter outside a to z
  person: '^[A-Za-z][A-Za-z0-9._-]{0,31}$',
  command: '^\\S(?:[^\\n\\r]{0,498}\\S)?$',
  folder: `^${INSIDE}[A-Za-z0-9._@+-]+(?:/[A-Za-z0-9._@+-]+)*/?$`,
  file: `^${INSIDE}[A-Za-z0-9._@+-]+(?:/[A-Za-z0-9._@+-]+)*$`,
  glob: `^${INSIDE}[A-Za-z0-9._@+*-]+(?:/[A-Za-z0-9._@+*-]+)*/?$`,
  label: '^[a-z][A-Za-z0-9-]{0,31}$',
  numbered: '^(?!-)[A-MO-Za-z0-9._*-]*N{2,}[A-MO-Za-z0-9._*-]*$',
  env: '^[A-Za-z_][A-Za-z0-9_]{0,99}\\*?$',
  forbid: '^(?:retry|hold)(?: \\S(?:[^\\n\\r]{0,78}\\S)?)?$',
  // an agent of agents.use, a check of tests.named
  name: '^[a-z0-9][a-z0-9-]{0,23}$',
  model: '^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,63}$',
  // a command that names {model}: its agent must have one
  modelPlace: '\\{model\\}',
  host: '^(?:\\*\\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$',
};
const P = Object.fromEntries(Object.entries(WORK_SHAPES).map(([name, source]) => [name, new RegExp(source, 'u')]));
const FROM = new RegExp(`^merges$|${WORK_SHAPES.stage}`, 'u');

const TAKES = {
  project: 'a name of lower case letters, digits and dashes, 24 at most',
  branch: 'the name of a branch, as integ/main',
  change: 'the name of a change, as its folder in openspec/changes: lower case letters, digits and dashes',
  person: 'a name as the key of a person carries it (--as): a letter a to z, then letters, digits, dots, dashes or underscores, 32 at most',
  stage: 'the name of a stage: lower case letters, digits and dashes, 24 at most, and not merges',
  command: 'a command on one line',
  folder: 'a folder of the project (a path from its root, without ..)',
  file: 'a file of the project (a path from its root, without ..)',
  glob: 'a file or a folder of the project, as openspec/config.yaml or .runline/',
  env: 'the name of an environment variable, as CLOUD_TOKEN or PAYMENT_*',
  host: 'the name of a host, as api.payments.example, without https:// or a path',
  forbid: 'retry or hold, alone or with words of a task title, as retry deploy',
  model: 'the name of a model, one word with no space, as opus or gpt-5-codex',
};

export const WORK_DEFAULTS = { timeLimit: '2h', attempts: 3, protect: ['.runline/'] };
/** How many finished items one merge may hold when the file says nothing: one, the merger as it always was. */
export const MERGE_BATCH_DEFAULT = 1;

/** The quote a one-line shell command leaves open (`'`, `"` or a backtick), or null. */
function openQuote(command) {
  let open = null;
  for (let i = 0; i < command.length; i += 1) {
    const c = command[i];
    if (open === "'") {
      if (c === "'") open = null;
    } else if (c === '\\') i += 1;
    else if (open) {
      if (c === open) open = null;
    } else if (c === "'" || c === '"' || c === '`') open = c;
  }
  return open;
}

/** The agent an attempt runs when `agents.command` is not written (docs/work-architecture.md). */
export const AGENT_COMMAND_DEFAULT = argvOf({ name: 'default', runner: DEFAULT_RUNNER, model: null, effort: null, command: null }).join(' ');
const STAGE_DEFAULTS = {
  from: 'merges: the first stage takes the newest merged commit',
  soak: 'none: the commit passes when its check passes',
  approve: 'nobody: deployed without a person',
  rollback: 'the way back deploys the last commit that passed',
};
const STAGE_KEYS = ['name', 'from', 'deploy', 'branch', 'check', 'soak', 'approve', 'rollback'];
const NO_MACHINE = Object.fromEntries(['runner', 'machine', 'machines'].map((key) => [key, IN_FLEET]));

/** One way to write a folder: `./a`, `a/` and `a` are `a`. */
export const sameFolder = (folder) => folder.split('/').filter((part) => part !== '' && part !== '.').join('/') || '.';

const numbers = (task) => task.split('.').map(Number);
const before = (a, b) => {
  const [x, y] = [numbers(a), numbers(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) if ((x[i] ?? -1) !== (y[i] ?? -1)) return (x[i] ?? -1) - (y[i] ?? -1);
  return 0;
};

/** By node, the group of nodes that reach each other (Tarjan, without recursion). `edges`: node to nodes. */
function circles(edges) {
  const index = new Map();
  const low = new Map();
  const group = new Map();
  const stack = [];
  const on = new Set();
  let next = 0;
  let groups = 0;
  const enter = (node) => {
    index.set(node, next);
    low.set(node, next);
    next += 1;
    stack.push(node);
    on.add(node);
  };
  for (const start of edges.keys()) {
    if (index.has(start)) continue;
    enter(start);
    const walk = [[start, 0]];
    while (walk.length) {
      const frame = walk.at(-1);
      const [node, at] = frame;
      const out = edges.get(node) ?? [];
      if (at < out.length) {
        frame[1] += 1;
        const to = out[at];
        if (!index.has(to)) {
          enter(to);
          walk.push([to, 0]);
        } else if (on.has(to)) low.set(node, Math.min(low.get(node), index.get(to)));
      } else {
        walk.pop();
        if (walk.length) low.set(walk.at(-1)[0], Math.min(low.get(walk.at(-1)[0]), low.get(node)));
        if (low.get(node) === index.get(node)) {
          let member;
          do {
            member = stack.pop();
            on.delete(member);
            group.set(member, groups);
          } while (member !== node);
          groups += 1;
        }
      }
    }
  }
  return group;
}

/**
 * Reads the text of a work file. Gives `{ work, defaults, problems }`: `work` is null when
 * there is any problem; `defaults` names each default it took, `[{ key, value }]`;
 * `problems` are all of them, `[{ file, line, key, message, nearest? }]`, in the order of the file.
 */
export function readWork(text, { file = WORK_FILE } = {}) {
  const s = open(text, file, { known: SECTIONS, required: ['project', 'integration', 'run', 'tests'], elsewhere: ELSEWHERE });
  const { top } = s;
  if (!top) return { work: null, defaults: [], problems: s.done(null).problems };
  const defaults = [];
  const byDefault = (key, value, given) => {
    defaults.push({ key, value });
    return given;
  };
  const values = (items) => items.map((item) => item.value);
  const map = () => Object.create(null);

  const project = s.words(top.get('project'), 'project', P.project, TAKES.project);
  const integration = s.words(top.get('integration'), 'integration', P.branch, TAKES.branch);

  // run: what to build, in order
  const start = s.count();
  const run = [];
  (s.list(top.get('run'), 'run', 'a list of changes') ?? []).forEach((item, i) => {
    const key = `run[${i + 1}]`;
    if (item.kind === 'list') s.say(item.line, key, 'takes the name of a change, or a map with change and waits, not a list');
    else if (item.kind === 'map') {
      const fields = s.map(item, key, item.line, { known: ['change', 'waits'], required: ['change'] });
      const change = s.words(fields.get('change'), `${key}.change`, P.change, TAKES.change);
      const waits = [];
      for (const entry of s.free(fields.get('waits'), `${key}.waits`, P.task, 'the number of a task, as 4.2, written without zeros in front') ?? []) {
        // one task it waits for, or a list of them
        const where = named(`${key}.waits`, entry.key);
        const afters = entry.value.kind === 'list'
          ? (s.wordList(entry.value, where, 'a list of tasks of other changes, as [billing 2.4, search 1.1]', P.wait, 'a change and a task, as billing 2.4') ?? []).map((one) => one.value)
          : [s.words(entry.value, where, P.wait, 'a change and a task, as billing 2.4')];
        for (const after of afters) if (after) waits.push({ task: entry.key, after: { change: after.split(' ')[0], task: after.split(' ')[1] }, line: entry.line });
      }
      if (change) run.push({ change, waits, line: item.line, key });
    } else {
      const change = s.words(item, key, P.change, TAKES.change);
      if (change) run.push({ change, waits: [], line: item.line, key });
    }
  });
  // Rules between two places of the file are judged only when run itself was read whole.
  const runRead = s.count() === start && top.has('run');
  const listed = new Map();
  if (runRead) {
    run.forEach((item, i) => {
      if (listed.has(item.change)) s.say(item.line, item.key, `is listed twice: it is already item ${listed.get(item.change) + 1} of run`);
      else listed.set(item.change, i);
    });
    // A task waits for the one it names, and for the tasks before it in its own change.
    const edges = new Map();
    const tasks = new Map();
    const node = (change, task) => {
      const name = `${change} ${task}`;
      if (!edges.has(name)) {
        edges.set(name, []);
        if (!tasks.has(change)) tasks.set(change, []);
        tasks.get(change).push(task);
      }
      return name;
    };
    const waits = run.flatMap((item) => item.waits.map((wait) => ({ item, wait })));
    for (const { item, wait } of waits) {
      if (!listed.has(wait.after.change)) s.say(wait.line, `${item.key}.waits.${wait.task}`, 'waits for a change that run does not list');
      else edges.get(node(wait.after.change, wait.after.task)).push(node(item.change, wait.task));
    }
    for (const [change, numbersOf] of tasks) {
      numbersOf.sort(before);
      for (let i = 1; i < numbersOf.length; i += 1) edges.get(`${change} ${numbersOf[i - 1]}`).push(`${change} ${numbersOf[i]}`);
    }
    const group = circles(edges);
    for (const { item, wait } of waits) {
      if (!listed.has(wait.after.change)) continue;
      const [from, to] = [`${wait.after.change} ${wait.after.task}`, `${item.change} ${wait.task}`];
      if (from === to) s.say(wait.line, `${item.key}.waits.${wait.task}`, 'waits for itself');
      else if (group.get(from) === group.get(to)) s.say(wait.line, `${item.key}.waits.${wait.task}`, 'is in a circle of waits: each task of the circle would wait for another, counting the tasks before it in its change');
    }
  }

  // people: a task that names one of them waits for a person
  const people = top.has('people')
    ? values(s.wordList(top.get('people'), 'people', 'a list of names', P.person, TAKES.person) ?? [])
    : byDefault('people', 'nobody: no task waits for a person by name', []);

  // tests: how the work is checked, each command read by `sh -c` wherever it runs (the runner, the
  // merger). A command is checked for known key formats only, and for a quote the shell would not close.
  const tests = { full: undefined, folders: map() };
  const testing = s.map(top.get('tests'), 'tests', top.line('tests'), { known: ['full', 'folders', 'named'], required: ['full'] });
  const shellCommand = (node, key, line) => {
    const command = s.words(node, key, P.command, TAKES.command, { command: true });
    if (command !== undefined && openQuote(command)) s.say(line, key, `leaves a quote open (${openQuote(command)}): the shell that runs it cannot read it`);
    return command;
  };
  if (testing) {
    tests.full = shellCommand(testing.get('full'), 'tests.full', testing.line('full'));
    if (!testing.has('folders')) byDefault('tests.folders', 'none: only the full suite is known');
    for (const entry of s.free(testing.get('folders'), 'tests.folders', P.folder, 'a folder of the project (a path from its root, without ..)') ?? []) {
      tests.folders[entry.key] = shellCommand(entry.value, named('tests.folders', entry.key), entry.line);
    }
    // named: checks a task adds with [check: <name>]; written only when the file writes them
    if (testing.has('named')) {
      tests.named = map();
      for (const entry of s.free(testing.get('named'), 'tests.named', P.name, 'the name of a check: lower case letters, digits and dashes, 24 at most') ?? []) {
        tests.named[entry.key] = shellCommand(entry.value, named('tests.named', entry.key), entry.line);
      }
    }
  }

  // owners: so two agents never touch the same folders. A folder has one owner in the file.
  const owners = map();
  const owned = new Map();
  if (!top.has('owners')) byDefault('owners', 'none: no folder is owned');
  for (const entry of s.free(top.get('owners'), 'owners', P.change, TAKES.change) ?? []) {
    const key = named('owners', entry.key);
    if (runRead && !listed.has(entry.key)) s.say(entry.line, key, 'is not a change that run lists');
    owners[entry.key] = map();
    for (const group of s.free(entry.value, key, P.group, 'the number of a group of tasks, as 2, written without zeros in front') ?? []) {
      owners[entry.key][group.key] = [];
      for (const folder of s.wordList(group.value, named(key, group.key), 'a list of folders', P.folder, TAKES.folder) ?? []) {
        const one = sameFolder(folder.value);
        if (owned.has(one)) s.say(folder.line, folder.key, `is the same folder as ${owned.get(one)}`);
        else {
          owned.set(one, folder.key);
          owners[entry.key][group.key].push(one);
        }
      }
    }
  }

  // numbered: resources numbered in order, reserved per agent
  const numbered = map();
  if (!top.has('numbered')) byDefault('numbered', 'none: nothing is numbered');
  for (const entry of s.free(top.get('numbered'), 'numbered', P.label, 'a name of letters, digits and dashes, as migrations') ?? []) {
    const key = named('numbered', entry.key);
    const fields = s.map(entry.value, key, entry.line, { known: ['folder', 'name'], required: ['folder', 'name'] });
    if (!fields) continue;
    numbered[entry.key] = {
      folder: s.words(fields.get('folder'), `${key}.folder`, P.folder, TAKES.folder),
      name: s.words(fields.get('name'), `${key}.name`, P.numbered, 'the name of its files with NN where the number goes, as "NNNN_*.sql"'),
    };
  }

  // agents: what they are told, and how long and how often they try
  const telling = top.has('agents') ? s.map(top.get('agents'), 'agents', top.line('agents'), { known: ['rules', 'timeLimit', 'attempts', 'command', 'fixes', 'use', 'default', 'review'] }) : null;
  const told = (name) => Boolean(telling?.has(name));
  const agents = {
    rules: told('rules') ? s.words(telling.get('rules'), 'agents.rules', P.file, TAKES.file) : byDefault('agents.rules', 'no file: agents get no rules of the project', null),
    timeLimit: told('timeLimit') ? s.unit(telling.get('timeLimit'), 'agents.timeLimit', 'time') : byDefault('agents.timeLimit', WORK_DEFAULTS.timeLimit, { ms: 7_200_000, written: WORK_DEFAULTS.timeLimit }),
    attempts: told('attempts') ? s.number(telling.get('attempts'), 'agents.attempts', { least: 1, most: 10 }, 'a whole number from 1 to 10') : byDefault('agents.attempts', String(WORK_DEFAULTS.attempts), WORK_DEFAULTS.attempts),
    // null: the default agent, AGENT_COMMAND_DEFAULT
    command: told('command') ? s.words(telling.get('command'), 'agents.command', P.command, TAKES.command, { command: true })
      : told('use') ? null : byDefault('agents.command', `the default agent, ${AGENT_COMMAND_DEFAULT}`, null),
  };
  // the keys of runline-runners are in the value only when written: a file without them reads as before
  if (told('fixes')) agents.fixes = s.number(telling.get('fixes'), 'agents.fixes', { least: 0, most: 5 }, 'a whole number of fix rounds, 0 to 5');
  if (told('use')) Object.assign(agents, readAgents(s, telling, { byDefault, fixesWritten: told('fixes') }));
  else for (const key of ['default', 'review']) if (told(key)) s.say(telling.line(key), `agents.${key}`, 'names an agent of agents.use, which this file does not write');

  // guard: enforced by the runner and the merge, not only said
  const guarding = top.has('guard') ? s.map(top.get('guard'), 'guard', top.line('guard'), { known: ['removeEnv', 'mergeEnv', 'blockHosts', 'protect', 'forbid'] }) : null;
  const guarded = (name, takes, pattern, each, value, given) => (guarding?.has(name)
    ? values(s.wordList(guarding.get(name), `guard.${name}`, takes, pattern, each) ?? [])
    : byDefault(`guard.${name}`, value, given));
  const guard = {
    removeEnv: guarded('removeEnv', 'a list of names of environment variables', P.env, TAKES.env, 'nothing is removed from the environment of an agent', []),
    // the only names of the coordinator's environment the merge suite and the merge review get, beside PATH and LANG
    mergeEnv: guarded('mergeEnv', 'a list of names of environment variables', P.env, TAKES.env, 'none: the merge suite and review get PATH, LANG, an empty HOME and TMPDIR only', []),
    blockHosts: guarded('blockHosts', 'a list of names of hosts', P.host, TAKES.host, 'no host is blocked', []),
    protect: guarded('protect', 'a list of files and folders', P.glob, TAKES.glob, WORK_DEFAULTS.protect.join(', '), [...WORK_DEFAULTS.protect]),
    // the ctl requests refused for this project, to anyone: `retry` or `hold`, alone or with words of the item's title (5.4)
    forbid: guarded('forbid', 'a list of ctl requests', P.forbid, TAKES.forbid, 'no ctl request is refused for the project', []),
  };

  // like agents.fixes, written into the value only when the file writes it: a file without it reads as before
  const merging = top.has('merge') ? s.map(top.get('merge'), 'merge', top.line('merge'), { known: ['batch'] }) : null;
  const merge = merging?.has('batch') ? { batch: s.number(merging.get('batch'), 'merge.batch', { least: 1, most: 5 }, 'a whole number of finished items one merge may hold, 1 to 5') } : null;

  const release = top.has('release') ? readRelease(s, top, { people: top.has('people') ? people : [], byDefault }) : byDefault('release', 'none: merged work is deployed nowhere', null);

  const work = {
    version: 1, project, integration,
    run: run.map(({ change, waits }) => ({ change, waits: waits.map(({ task, after }) => ({ task, after })) })),
    people, tests, owners, numbered, agents, guard, ...(merge && { merge }), release,
  };
  const { value, problems } = s.done(work);
  return { work: value, defaults: value ? defaults : [], problems };
}

/**
 * agents.use, agents.default and agents.review: the named agents, each with its runner and what
 * its runner takes. Gives `{ use, default, review }` for the agents value.
 */
function readAgents(s, telling, { byDefault, fixesWritten }) {
  const use = Object.create(null);
  if (telling.has('command')) s.say(telling.line('command'), 'agents.command', 'goes without agents.use: agents.command is the one agent of a project that names none; write it as an agent of agents.use');
  const entries = s.free(telling.get('use'), 'agents.use', P.name, 'the name of an agent: lower case letters, digits and dashes, 24 at most') ?? [];
  if (telling.get('use')?.kind === 'map' && !telling.get('use').entries.length) s.say(telling.line('use'), 'agents.use', 'names no agent: write one, or leave agents.use out for the default agent');
  for (const entry of entries) {
    const key = named('agents.use', entry.key);
    const fields = s.map(entry.value, key, entry.line, { known: ['runner', 'model', 'effort', 'command'], required: ['runner'], takes: 'an agent' });
    if (!fields) continue;
    const runner = s.oneOf(fields.get('runner'), `${key}.runner`, RUNNER_NAMES, `${RUNNER_NAMES.slice(0, -1).join(', ')} or ${RUNNER_NAMES.at(-1)}`);
    const row = runner ? RUNNERS[runner] : null;
    const model = fields.has('model') ? s.words(fields.get('model'), `${key}.model`, P.model, TAKES.model) ?? null : null;
    const effort = fields.has('effort') ? s.oneOf(fields.get('effort'), `${key}.effort`, EFFORTS, `${EFFORTS.slice(0, -1).join(', ')} or ${EFFORTS.at(-1)}`) ?? null : null;
    const command = fields.has('command') ? s.words(fields.get('command'), `${key}.command`, P.command, TAKES.command, { command: true }) ?? null : null;
    if (row && !row.model && fields.has('model')) s.say(fields.line('model'), `${key}.model`, `a ${runner} agent runs its command with no model`);
    if (row && !row.effort && fields.has('effort')) s.say(fields.line('effort'), `${key}.effort`, row.model ? `runner ${runner} takes no effort` : `a ${runner} agent runs its command with no effort`);
    if (row && !row.line && !fields.has('command')) s.say(entry.line, `${key}.command`, `is missing: a ${runner} agent runs its command`);
    if (command && P.modelPlace.test(command) && !fields.has('model')) s.say(fields.line('command'), `${key}.command`, 'names {model}, and the agent has no model');
    use[entry.key] = { name: entry.key, runner, model, effort, command };
  }
  const names = Object.keys(use);
  const pick = (which) => {
    if (!telling.has(which)) return undefined;
    const name = s.words(telling.get(which), `agents.${which}`, P.name, 'the name of an agent of agents.use');
    if (name === undefined || !entries.length) return name;
    if (!Object.hasOwn(use, name)) {
      const near = nearest(name, names);
      s.say(telling.line(which), `agents.${which}`, `is not an agent of agents.use${near ? `, did you mean ${near}?` : ''}`, near);
    } else if (which === 'review' && use[name].runner && !RUNNERS[use[name].runner].line) {
      s.say(telling.line(which), 'agents.review', `is a ${use[name].runner} agent: a script runs a command and cannot review`);
    }
    return name;
  };
  const written = { default: pick('default'), review: pick('review') };
  if (!fixesWritten) byDefault('agents.fixes', `${FIXES_DEFAULT}: two fix rounds before a failure counts`);
  if (written.default === undefined) byDefault('agents.default', names.length ? `${names[0]}: the first agent of agents.use` : 'the first agent of agents.use');
  if (written.review === undefined) byDefault('agents.review', 'an agent of another runner when there is one, else agents.default');
  return { use, default: written.default ?? names[0] ?? null, review: written.review ?? null };
}

/**
 * The agents of a work file with every default taken: the one place that knows them. A file
 * without agents.use has one agent, `default`, running agents.command or the default line.
 * @param {object} work  the value readWork gives
 * @returns {import('./types.js').AgentPlan}
 */
export function agentsOf(work) {
  const { agents, tests } = work;
  const named = { ...(tests.named ?? {}) };
  const fixes = agents.fixes ?? FIXES_DEFAULT;
  if (!agents.use) return { use: { default: { name: 'default', runner: DEFAULT_RUNNER, model: null, effort: null, command: agents.command ?? null } }, default: 'default', review: null, fixes, named };
  return { use: structuredClone(agents.use), default: agents.default, review: agents.review ?? null, fixes, named };
}

/**
 * The merger's settings of a work file with every default taken: how many finished items one
 * merge may hold, `batch`. One is today's merger, a merge, a suite and a review per item.
 * @param {object} work  the value readWork gives
 * @returns {import('./types.js').MergePlan}
 */
export const mergeOf = (work) => ({ batch: work.merge?.batch ?? MERGE_BATCH_DEFAULT });

/**
 * Who reviews the work of an agent (the owner's answer of 2026-12-04): when the project declares
 * agents of two runners or more (a script does not count), an agent of another runner than the
 * one that did the work: agents.review when it is one, else agents.default when it is, else the
 * first in the file. Otherwise agents.review, else agents.default. A script's work has no review.
 * `placeable`, the runners the fleet holds an account of (with `script`): when no agent of another
 * runner can be placed, the review does not wait forever, it runs on agents.review when that can
 * be placed, else the default (reviewsNote says so). An account that exists but is paused or busy
 * is placement's: the review waits for it. No `placeable`: every runner counts.
 * @param {import('./types.js').AgentPlan} plan
 * @param {string} name  the agent that did the work
 * @param {ReadonlySet<import('./types.js').RunnerName>} [placeable]
 * @returns {string | null}
 */
export function reviewerOf(plan, name, placeable) {
  const worker = plan.use[name];
  if (!worker || !RUNNERS[worker.runner].line) return null;
  const can = (agent) => !placeable || placeable.has(plan.use[agent]?.runner);
  const others = Object.values(plan.use).filter((agent) => RUNNERS[agent.runner].line && agent.runner !== worker.runner).map((agent) => agent.name);
  const placed = others.filter(can);
  if (placed.length) return [plan.review, plan.default].find((one) => placed.includes(one)) ?? placed[0];
  if (others.length) return [plan.review, plan.default].find((one) => one && can(one)) ?? plan.default;
  return plan.review ?? plan.default;
}

/**
 * Why reviews are not cross-runner on this fleet, said by check, ctl status and the report: the
 * project declares agents of two runners or more and, for the work of one runner the fleet can run,
 * no machine holds an account of any other. Null when every review is cross-runner as written.
 * @param {import('./types.js').AgentPlan} plan
 * @param {ReadonlySet<import('./types.js').RunnerName>} placeable
 * @returns {string | null}
 */
export function reviewsNote(plan, placeable) {
  const agents = Object.values(plan.use).filter((agent) => RUNNERS[agent.runner].line);
  const runners = [...new Set(agents.map((agent) => agent.runner))];
  if (runners.length < 2) return null;
  const said = runners.filter((runner) => placeable.has(runner) && !runners.some((other) => other !== runner && placeable.has(other))).map((runner) => {
    const reviewer = reviewerOf(plan, agents.find((agent) => agent.runner === runner).name, placeable);
    const missing = runners.filter((other) => other !== runner);
    return `no machine of the fleet holds an account of ${missing.join(' or ')}, so the work of ${runner} agents is reviewed by ${reviewer} (${plan.use[reviewer].runner})`;
  });
  return said.length ? `reviews are not cross-runner: ${said.join('; ')}` : null;
}

/**
 * release: the stages a merged commit goes through, in order. Gives `{ stages: Stage[] }`.
 * A stage takes from `merges` or from another stage, deploys by a command or by its branch
 * env/<name>, and is always checked. The machine that runs them is named in fleet.yaml.
 */
function readRelease(s, top, { people, byDefault }) {
  const fields = s.map(top.get('release'), 'release', top.line('release'), { known: ['stages'], required: ['stages'], elsewhere: NO_MACHINE });
  if (!fields || !fields.has('stages')) return undefined;
  const items = s.list(fields.get('stages'), 'release.stages', 'a list of stages, in the order a commit goes through them');
  if (!items) return undefined;
  if (!items.length) return void s.say(fields.line('stages'), 'release.stages', 'takes at least one stage: without a release section nothing is deployed');
  const seen = new Map();
  let before = null;
  let names = 0;
  const read = items.map((item, i) => {
    let key = `release.stages[${i + 1}]`;
    // the name first, so every other problem of the stage names it
    const nameNode = item.kind === 'map' ? item.entries.find((entry) => entry.key === 'name') : undefined;
    const name = nameNode ? s.words(nameNode.value, `${key}.name`, P.stage, TAKES.stage) : undefined;
    if (name !== undefined) {
      names += 1;
      if (seen.has(name)) s.say(nameNode.line, `${key}.name`, `is listed twice: it is already stage ${seen.get(name) + 1} of release.stages`);
      else {
        seen.set(name, i);
        key = named('release.stages', name);
      }
    }
    const stage = s.map(item, key, item.line, { known: STAGE_KEYS, required: ['name', 'check'], elsewhere: NO_MACHINE, takes: 'a stage' });
    if (!stage) return null;
    const from = stage.has('from') ? s.words(stage.get('from'), `${key}.from`, FROM, 'merges, or the name of a stage') : null;
    const command = (field) => (stage.has(field) ? s.words(stage.get(field), `${key}.${field}`, P.command, TAKES.command, { command: true }) : null);
    const deploy = command('deploy');
    const branch = stage.has('branch') ? s.truth(stage.get('branch'), `${key}.branch`, 'true: the pipeline deploys the branch env/<stage>') : null;
    if (branch === false) s.say(stage.line('branch'), `${key}.branch`, 'takes true: the pipeline deploys the branch env/<stage>; for a command, write deploy');
    if (stage.has('deploy') && stage.has('branch')) s.say(item.line, key, 'takes deploy, a command, or branch: true, not both');
    else if (!stage.has('deploy') && !stage.has('branch')) s.say(item.line, key, 'takes deploy, a command, or branch: true: how the stage is deployed');
    const check = command('check');
    const soak = stage.has('soak') ? s.unit(stage.get('soak'), `${key}.soak`, 'time') : null;
    const approve = stage.has('approve') ? s.wordList(stage.get('approve'), `${key}.approve`, 'a list of names, of people', P.person, TAKES.person) : null;
    if (approve && name !== undefined) for (const one of approve) if (!people.includes(one.value)) s.say(one.line, one.key, 'is not a person of people: only a person the file names approves a stage');
    const rollback = command('rollback');
    if (name === undefined || seen.get(name) !== i) return null;
    if (!stage.has('from')) byDefault(`${key}.from`, before === null ? STAGE_DEFAULTS.from : `${before}: the stage before`);
    before = name;
    if (!stage.has('soak')) byDefault(`${key}.soak`, STAGE_DEFAULTS.soak);
    if (!stage.has('approve')) byDefault(`${key}.approve`, STAGE_DEFAULTS.approve);
    if (!stage.has('rollback')) byDefault(`${key}.rollback`, STAGE_DEFAULTS.rollback);
    return {
      key, fromLine: stage.line('from'), from,
      stage: { name, from, deploy: deploy ? { kind: 'command', command: deploy } : { kind: 'branch' }, check, soakMs: soak?.ms ?? 0, approve: (approve ?? []).map((one) => one.value), rollback },
    };
  });
  // Where each stage takes from: written, or the stage before. Judged only for stages read whole.
  const stages = read.filter(Boolean);
  const index = new Map(stages.map((one, i) => [one.stage.name, i]));
  stages.forEach((one, i) => {
    if (one.from === null) one.stage.from = i === 0 ? 'merges' : stages[i - 1].stage.name;
  });
  for (const one of stages) {
    if (one.from === null || one.from === undefined || one.from === 'merges') continue;
    if (!index.has(one.from)) {
      if (names === items.length) s.say(one.fromLine, `${one.key}.from`, 'is not a stage of release.stages');
      continue;
    }
    // follow where it takes from: back to itself is a cycle; to a stage written later, the order is wrong
    let at = one.stage.name;
    const walked = new Set();
    while (at !== 'merges' && index.has(at) && !walked.has(at)) {
      walked.add(at);
      at = stages[index.get(at)].stage.from;
    }
    if (at === one.stage.name) s.say(one.fromLine, `${one.key}.from`, 'is in a cycle of stages: no commit could ever reach it');
    else if (index.get(one.from) > index.get(one.stage.name)) s.say(one.fromLine, `${one.key}.from`, 'names a stage written after it: stages are written in the order a commit goes through them');
  }
  return { stages: stages.map((one) => one.stage) };
}
