// .runline/work.yaml, in the repository of a project: what to build and under which rules.
// Six sections, read top to bottom: what (run), who (people), how it is checked (tests),
// who touches what (owners, numbered), what agents are told (agents), what is enforced (guard).
// Only version, project, integration, run and tests.full are required.

import { open } from './shape.js';
import { nearest } from './words.js';

export const WORK_FILE = '.runline/work.yaml';

const SECTIONS = ['version', 'project', 'integration', 'run', 'people', 'tests', 'owners', 'numbered', 'agents', 'guard'];
const IN_FLEET = 'machines go in .runline/fleet.yaml, which serves every project: the file of a project names none';
const ELSEWHERE = Object.fromEntries(['machines', 'machine', 'coordinator', 'accounts', 'account', 'fleet', 'hosts', 'ssh', 'slots', 'limits'].map((key) => [key, IN_FLEET]));

const INSIDE = '(?!.*(?:^|/)\\.\\.(?:/|$))'; // never out of the project by ..
/** The shapes of the words of the file. The same sources are in schemas/work.schema.json. */
export const WORK_SHAPES = {
  project: '^[a-z][a-z0-9-]{0,23}$',
  branch: '^(?!.*(?:\\.\\.|//))[A-Za-z0-9](?:[A-Za-z0-9._/-]{0,98}[A-Za-z0-9_-])?$',
  change: '^[a-z0-9][a-z0-9-]{0,63}$',
  task: '^[0-9]{1,3}(?:\\.[0-9]{1,3}){0,2}$',
  wait: '^[a-z0-9][a-z0-9-]{0,63} [0-9]{1,3}(?:\\.[0-9]{1,3}){0,2}$',
  group: '^[0-9]{1,3}(?:\\.[0-9]{1,3})?$',
  person: '^\\S(?:[^\\n\\r]{0,38}\\S)?$',
  command: '^\\S(?:[^\\n\\r]{0,498}\\S)?$',
  folder: `^${INSIDE}[A-Za-z0-9._@+-]+(?:/[A-Za-z0-9._@+-]+)*/?$`,
  file: `^${INSIDE}[A-Za-z0-9._@+-]+(?:/[A-Za-z0-9._@+-]+)*$`,
  glob: `^${INSIDE}[A-Za-z0-9._@+*-]+(?:/[A-Za-z0-9._@+*-]+)*/?$`,
  label: '^[a-z][A-Za-z0-9-]{0,31}$',
  numbered: '^[A-MO-Za-z0-9._*-]*N{2,}[A-MO-Za-z0-9._*-]*$',
  env: '^[A-Za-z_][A-Za-z0-9_]{0,99}\\*?$',
  host: '^(?:\\*\\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$',
};
const P = Object.fromEntries(Object.entries(WORK_SHAPES).map(([name, source]) => [name, new RegExp(source, 'u')]));

const TAKES = {
  project: 'a name of lower case letters, digits and dashes, 24 at most',
  branch: 'the name of a branch, as integ/main',
  change: 'the name of a change, as its folder in openspec/changes: lower case letters, digits and dashes',
  person: 'a name',
  command: 'a command on one line',
  folder: 'a folder of the project (a path from its root, without ..)',
  file: 'a file of the project (a path from its root, without ..)',
  glob: 'a file or a folder of the project, as openspec/config.yaml or .runline/',
  env: 'the name of an environment variable, as CLOUD_TOKEN or PAYMENT_*',
  host: 'the name of a host, as api.payments.example, without https:// or a path',
};

export const WORK_DEFAULTS = { timeLimit: '2h', attempts: 3, protect: ['.runline/'] };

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

  const project = s.words(top.get('project'), 'project', P.project, TAKES.project);
  const integration = s.words(top.get('integration'), 'integration', P.branch, TAKES.branch);

  // run: what to build, in order
  const before = s.count();
  const run = [];
  (s.list(top.get('run'), 'run', 'a list of changes') ?? []).forEach((item, i) => {
    const key = `run[${i + 1}]`;
    if (item.kind === 'list') s.say(item.line, key, 'takes the name of a change, or a map with change and waits, not a list');
    else if (item.kind === 'map') {
      const fields = s.map(item, key, item.line, { known: ['change', 'waits'], required: ['change'] });
      const change = s.words(fields.get('change'), `${key}.change`, P.change, TAKES.change);
      const waits = [];
      for (const entry of s.free(fields.get('waits'), `${key}.waits`, P.task, 'the number of a task, as 4.2') ?? []) {
        const after = s.words(entry.value, `${key}.waits.${entry.key}`, P.wait, 'a change and a task, as billing 2.4');
        if (after) waits.push({ task: entry.key, after: { change: after.split(' ')[0], task: after.split(' ')[1] }, line: entry.line });
      }
      if (change) run.push({ change, waits, line: item.line, key });
    } else {
      const change = s.words(item, key, P.change, TAKES.change);
      if (change) run.push({ change, waits: [], line: item.line, key });
    }
  });
  const listed = run.map((item) => item.change);
  // Rules between two places of the file are judged only when run itself was read whole.
  const runRead = s.count() === before && top.has('run');
  if (runRead) {
    run.forEach((item, i) => {
      const first = listed.indexOf(item.change);
      if (first !== i) s.say(item.line, item.key, `is listed twice: ${item.change} is already item ${first + 1} of run`);
      for (const wait of item.waits) {
        if (listed.includes(wait.after.change)) continue;
        const near = nearest(wait.after.change, listed);
        s.say(wait.line, `${item.key}.waits.${wait.task}`, `waits for a change that run does not list${near ? `, did you mean ${near}?` : ''}`, near);
      }
    });
  }

  // people: a task that names one of them waits for a person
  const people = top.has('people')
    ? values(s.wordList(top.get('people'), 'people', 'a list of names', P.person, TAKES.person) ?? [])
    : byDefault('people', 'nobody: no task waits for a person by name', []);

  // tests: how the work is checked
  const tests = { full: undefined, folders: {} };
  const testing = s.map(top.get('tests'), 'tests', top.line('tests'), { known: ['full', 'folders'], required: ['full'] });
  if (testing) {
    tests.full = s.words(testing.get('full'), 'tests.full', P.command, TAKES.command);
    if (!testing.has('folders')) byDefault('tests.folders', 'none: only the full suite is known');
    for (const entry of s.free(testing.get('folders'), 'tests.folders', P.folder, 'a folder of the project (a path from its root, without ..)') ?? []) {
      tests.folders[entry.key] = s.words(entry.value, `tests.folders.${entry.key}`, P.command, TAKES.command);
    }
  }

  // owners: so two agents never touch the same folders
  const owners = {};
  if (!top.has('owners')) byDefault('owners', 'none: no folder is owned');
  for (const entry of s.free(top.get('owners'), 'owners', P.change, TAKES.change) ?? []) {
    const key = `owners.${entry.key}`;
    if (runRead && !listed.includes(entry.key)) {
      const near = nearest(entry.key, listed);
      s.say(entry.line, key, `is not a change that run lists${near ? `, did you mean ${near}?` : ''}`, near);
    }
    owners[entry.key] = {};
    for (const group of s.free(entry.value, key, P.group, 'the number of a group of tasks, as 2') ?? []) {
      owners[entry.key][group.key] = values(s.wordList(group.value, `${key}.${group.key}`, 'a list of folders', P.folder, TAKES.folder) ?? []);
    }
  }

  // numbered: resources numbered in order, reserved per agent
  const numbered = {};
  if (!top.has('numbered')) byDefault('numbered', 'none: nothing is numbered');
  for (const entry of s.free(top.get('numbered'), 'numbered', P.label, 'a name of letters, digits and dashes, as migrations') ?? []) {
    const key = `numbered.${entry.key}`;
    const fields = s.map(entry.value, key, entry.line, { known: ['folder', 'name'], required: ['folder', 'name'] });
    if (!fields) continue;
    numbered[entry.key] = {
      folder: s.words(fields.get('folder'), `${key}.folder`, P.folder, TAKES.folder),
      name: s.words(fields.get('name'), `${key}.name`, P.numbered, 'the name of its files with NN where the number goes, as "NNNN_*.sql"'),
    };
  }

  // agents: what they are told, and how long and how often they try
  const telling = top.has('agents') ? s.map(top.get('agents'), 'agents', top.line('agents'), { known: ['rules', 'timeLimit', 'attempts'] }) : null;
  const told = (name) => Boolean(telling?.has(name));
  const agents = {
    rules: told('rules') ? s.words(telling.get('rules'), 'agents.rules', P.file, TAKES.file) : byDefault('agents.rules', 'no file: agents get no rules of the project', null),
    timeLimit: told('timeLimit') ? s.unit(telling.get('timeLimit'), 'agents.timeLimit', 'time') : byDefault('agents.timeLimit', WORK_DEFAULTS.timeLimit, { minutes: 120, written: WORK_DEFAULTS.timeLimit }),
    attempts: told('attempts') ? s.number(telling.get('attempts'), 'agents.attempts', { least: 1, most: 10 }, 'a whole number from 1 to 10') : byDefault('agents.attempts', String(WORK_DEFAULTS.attempts), WORK_DEFAULTS.attempts),
  };

  // guard: enforced by the runner and the merge, not only said
  const guarding = top.has('guard') ? s.map(top.get('guard'), 'guard', top.line('guard'), { known: ['removeEnv', 'blockHosts', 'protect'] }) : null;
  const guarded = (name, takes, pattern, each, value, given) => (guarding?.has(name)
    ? values(s.wordList(guarding.get(name), `guard.${name}`, takes, pattern, each) ?? [])
    : byDefault(`guard.${name}`, value, given));
  const guard = {
    removeEnv: guarded('removeEnv', 'a list of names of environment variables', P.env, TAKES.env, 'nothing is removed from the environment of an agent', []),
    blockHosts: guarded('blockHosts', 'a list of names of hosts', P.host, TAKES.host, 'no host is blocked', []),
    protect: guarded('protect', 'a list of files and folders', P.glob, TAKES.glob, WORK_DEFAULTS.protect.join(', '), [...WORK_DEFAULTS.protect]),
  };

  const work = {
    version: 1, project, integration,
    run: run.map(({ change, waits }) => ({ change, waits: waits.map(({ task, after }) => ({ task, after })) })),
    people, tests, owners, numbered, agents, guard,
  };
  const { value, problems } = s.done(work);
  return { work: value, defaults: value ? defaults : [], problems };
}
