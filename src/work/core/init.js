// The two files as `runline work init` writes them: every section with a comment that says
// what it is for, what was found written for real, the rest as an example in comments.
// The examples are the invented project and fleet of docs/work.md.

import { parseYaml } from './yaml.js';

/** A name runline takes for a project, from the name of a package or of a folder. */
export function projectName(name) {
  const plain = String(name).replace(/^@[^/]*\//, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+/, '').slice(0, 24).replace(/-+$/, '');
  return plain || 'project';
}

const lines = (...parts) => `${parts.flat().join('\n')}\n`;

/**
 * A word as it is written in one of the files: plainly when the reader reads it back as
 * the same word, else in double quotes. `yes`, `42`, `null`, `0015`, `@scope/pkg` are quoted.
 * A key is written plainly only when it would also be read as itself in the place of a value.
 */
export function yamlWord(text, { key = false } = {}) {
  const word = String(text);
  const one = (yaml, pick) => {
    const got = parseYaml(yaml);
    return got.problems.length ? undefined : pick(got.root);
  };
  const scalar = (node) => (node?.kind === 'scalar' && !node.quoted ? node.value : undefined);
  const asItself = word !== '' && !/[\r\n]/.test(word)
    && one(`- ${word}\n`, (root) => (root?.kind === 'list' && root.items.length === 1 ? scalar(root.items[0]) : undefined)) === word
    && one(`k: ${word}\n`, (root) => (root?.kind === 'map' && root.entries.length === 1 ? scalar(root.entries[0].value) : undefined)) === word
    && (!key || one(`${word}: 1\n`, (root) => (root?.kind === 'map' && root.entries.length === 1 && root.entries[0].value.value === 1 ? root.entries[0].key : undefined)) === word);
  if (asItself) return word;
  const escaped = word.replace(/[\\"]/g, '\\$&').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, (c) => {
    const code = c.charCodeAt(0);
    return c === '\n' ? '\\n' : c === '\t' ? '\\t' : code < 256 ? `\\x${code.toString(16).padStart(2, '0')}` : `\\u${code.toString(16).padStart(4, '0')}`;
  });
  return `"${escaped}"`;
}
const w = yamlWord;
const k = (text) => yamlWord(text, { key: true });

/** `changes`: names in order. `full`: the command of the whole suite, or null. `folders`: `[[folder, command]]`. */
export function workYaml({ project, changes, full, folders }) {
  return lines(
    '# .runline/work.yaml: what runline work builds in this project, and under which rules.',
    '# Read strictly: `runline work check` tells every problem with its line.',
    '# No secret goes here: name the environment variable or the file that holds it.',
    'version: 1',
    `project: ${w(project)}`,
    'integration: integ/main        # finished work is merged into this branch',
    '',
    '# What to build, in order (run). Each name is a folder of openspec/changes.',
    '# A task of one change can wait for a task of another:',
    '#   - change: search',
    '#     waits: { "4.2": billing 2.4 }   # search 4.2 starts after billing 2.4',
    changes.length ? ['run:', ...changes.map((change) => `  - ${w(change)}`)] : 'run: []',
    '',
    '# Who answers (people). A task that names one of them waits for a person.',
    '# people: [Ada, Linus]',
    '',
    '# How the work is checked (tests). full is the whole suite; folders, the suite of one folder.',
    'tests:',
    full ? `  full: ${w(full)}` : '  full:                         # the command of the whole suite, as npm test',
    folders.length ? ['  folders:', ...folders.map(([folder, command]) => `    ${k(folder)}: ${w(command)}`)] : ['  # folders:', '  #   packages/db: npm test -w db'],
    '',
    '# Who touches what (owners, numbered), so two agents never work in the same folders.',
    '# By change, then by group of tasks, the folders that group may change:',
    '# owners:',
    '#   billing:',
    '#     "2": [packages/db, apps/api/src/billing]',
    '# What is numbered in order, as migrations, is reserved per agent:',
    '# numbered:',
    '#   migrations: { folder: packages/db/migrations, name: "NNNN_*.sql" }',
    '',
    '# What agents are told (agents), how long an attempt may last, how many a task gets.',
    '# agents:',
    '#   rules: .runline/rules.md      # given word for word to every agent',
    '#   timeLimit: 2h                 # s for seconds, m for minutes, h for hours',
    '#   attempts: 3',
    '#   command: claude -p {text} --output-format stream-json --verbose   # the agent an attempt runs',
    '',
    '# What is enforced (guard), by the runner and the merge, not only said.',
    '# guard:',
    '#   removeEnv: [PAYMENT_*, CLOUD_TOKEN]          # names taken out of the environment of agents',
    '#   mergeEnv: [CI]                               # the only names the merge suite and review get, with PATH',
    '#   blockHosts: [api.payments.example]           # hosts to keep agents from: read, not enforced yet',
    '#   protect: [.runline/, openspec/config.yaml]   # files an agent cannot change',
    '#   forbid: [retry deploy]                       # ctl requests refused for this project, whoever asks',
    '',
    '# Where merged work goes live (release), stage after stage. Without it, nothing is deployed.',
    '# release:',
    '#   stages:',
    '#     - name: production',
    '#       from: merges                # the newest merged commit',
    '#       deploy: npm run deploy',
    '#       check: npm run check',
    '#       soak: 10m                   # checked again until 10 minutes have passed',
    '#       approve: [Ada]              # a person of people approves each commit',
    '#       rollback: npm run rollback',
  );
}

/** `machines`: `[{ name, local, ssh, root, runline, node }]`, as the page reads them. Shown only: no coordinator, no slots. */
export function fleetYaml({ machines }) {
  return fleetText({ machines, ready: false });
}

/**
 * The fleet init writes when it finds no older runline.hosts.json: this machine, `local: true`,
 * the coordinator, with `account: main`, an account `main: subscription` and `slots: 2`, every
 * other section as a comment, so `runline work init` then `runline work local` is a first run. 7.2.
 * `runners`: the other runners the project's agents declare (not Claude's, not a script): each gets
 * an account of its name on this machine, so their work is placed too.
 * @param {{ name: string, runners?: string[] }} machine  this machine, under the name `fleetYaml` would give it
 * @returns {string}
 */
export function readyFleetYaml({ name, runners = [] }) {
  return fleetText({ machines: [{ name, local: true }], ready: true, runners });
}

function fleetText({ machines, ready, runners = [] }) {
  const first = w(machines[0].name);
  return lines(
    '# This file holds the addresses of your machines: keep it out of a repository that others read.',
    '# .runline/fleet.yaml: where work may run. It names machines and never a project,',
    '# so one fleet serves many. Read strictly: `runline work check` tells every problem.',
    '# No secret goes here: accounts are labels, each login stays on its machine.',
    'version: 1',
    '',
    '# The machine that holds the queue (coordinator). Without one, no work is placed.',
    ready ? `coordinator: ${first}` : `# coordinator: ${first}`,
    '',
    '# The accounts of the agents (accounts), as labels: subscription, or api-key with what it may spend.',
    ready ? ['accounts:', '  main: subscription', ...runners.map((runner) => `  ${runner}: { kind: subscription, runner: ${runner} }`), '  # spare: { kind: api-key, monthlyCap: 400 USD }'] : ['# accounts:', '#   main: subscription', '#   spare: { kind: api-key, monthlyCap: 400 USD }'],
    '',
    '# Where work may run (machines), by name. local: true is the machine runline runs on;',
    '# another one is reached over ssh, as',
    '#     ssh: dev@10.0.0.11',
    '#     root: /srv/atlas            # the folder of the project there',
    ready ? '# A machine without slots is shown on the page and never given work. A machine may also have'
      : '# A machine without slots is shown on the page and never given work. To give it work, add',
    ...(ready ? [] : ['#     account: main', '#     slots: 4                    # agents at once']),
    '#     limits: { load: 28, freeMemory: 16GB, freeDisk: 20% }   # beyond them it takes nothing',
    '#     only: [on-power, awake]     # when it may work',
    'machines:',
    machines.flatMap((machine) => (machine.local ? [`  ${k(machine.name)}:`, '    local: true', ...(ready ? [`    account: ${runners.length ? `[main, ${runners.join(', ')}]` : 'main'}`, '    slots: 2                      # agents at once'] : [])] : [
      `  ${k(machine.name)}:`,
      `    ssh: ${w(machine.ssh)}`,
      `    root: ${w(machine.root)}`,
      ...(machine.runline ? [`    runline: ${w(machine.runline)}`] : []),
      ...(machine.runline && machine.node && machine.node !== 'node' ? [`    node: ${w(machine.node)}`] : []),
    ])),
  );
}
