// The world of the end-to-end test: a real git remote holding the invented project atlas, the
// real coordinator with every real part, two machines (alpha, beta) with the real runner and
// machine agent, and only the outside world faked: ssh (a transport that runs the forced
// command `runline work sync --machine <name>`), the agent (a scripted command, agent.mjs),
// the machines' readings, and the clock, which moves only when a round moves it.
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { fakeClock } from '../fakes/clock.js';
import { fakeRepo, gitSync, tasksMd } from '../fakes/repo.js';
import { coordinatorOf } from '../../../src/work/coordinator.js';
import { createMachine } from '../../../src/work/machine.js';
import { createRunner } from '../../../src/work/attempt.js';
import { runSync } from '../../../src/work/sync.js';
import { runCtl } from '../../../src/work/ctl.js';
import { STATE_FILE, openState } from '../../../src/work/state.js';
import { foldersOverlap } from '../../../src/work/core/queue.js';

const AGENT = join(import.meta.dirname, 'agent.mjs');
const GB = 1e9;
const ROOMY = { cores: 16, load: [1, 1, 1], ram: { total: 64 * GB, available: 60 * GB, pressure: 'normal' }, disk: { total: 1e12, available: 8e11 } };
export const STEP_MS = 5_000;
const realWait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const BILLING = tasksMd([
  ['1. Store', ['1.1 Add the accounts table', false], ['1.2 Add the invoices table', false]],
  ['2. Page', ['2.1 Show the invoices page', false], ['2.2 Link the page from the menu', false]],
]);
export const SEARCH = tasksMd([
  ['1. Index', ['1.1 Index the accounts', false], ['1.2 Search the invoices', false], ['1.3 Rank the results', false]],
  ['2. Show', ['2.1 Highlight the terms', false]],
]);
/** Every item of the whole fixture, and the orders it must respect: [before, after]. */
export const ITEMS = ['billing/1.1', 'billing/1.2', 'billing/2.1', 'billing/2.2', 'search/1.1', 'search/1.2', 'search/1.3', 'search/2.1'].map((t) => `atlas/${t}`);
export const ORDER = [['billing/1.1', 'billing/1.2'], ['billing/2.1', 'billing/2.2'], ['search/1.1', 'search/1.2'], ['search/1.2', 'search/1.3'], ['search/1.3', 'search/2.1'], ['billing/2.1', 'search/1.2']].map((pair) => pair.map((t) => `atlas/${t}`));

const workYaml = ({ small, search, forbid = [], runners = false, use = null }) => `version: 1
project: atlas
integration: integ/main
run:
  - billing
${search ? '  - change: search\n    waits: { "1.2": billing 2.1 }\n' : ''}people: [maya, sam]
tests:
  full: sh test.sh
  folders:
    db: sh test.sh db
    web: sh test.sh web
  named:
    lint: sh test.sh lint
owners:
  billing:
    "1": [db]
${small ? '' : '    "2": [web]\n'}numbered:
  migrations: { folder: db/migrations, name: "NNNN_*.sql" }
agents:
  rules: .runline/rules.md
  timeLimit: 30m
  attempts: 3
${runners ? `  use:
    careful: { runner: claude, model: opus, effort: high }
    quick: { runner: codex, model: gpt-5-codex, effort: low }
  default: careful
` : use ? `  use:\n${Object.entries({ scripted: { runner: 'claude', command: `node ${AGENT} {file}` }, ...use }).map(([name, keys]) => `    ${name}:\n${Object.entries(keys).map(([key, value]) => `      ${key}: ${value}\n`).join('')}`).join('')}` : `  command: node ${AGENT} {file}
`}guard:
  mergeEnv: [FAULTS, E2E_PLAN, E2E_DIR]
${forbid.length ? `  forbid: [${forbid.join(', ')}]\n` : ''}release:
  stages:
    - name: development
      deploy: sh deploy.sh
      check: sh check.sh
    - name: staging
      deploy: sh deploy.sh
      check: sh check.sh
    - name: production
      deploy: sh deploy.sh
      check: sh check.sh
      approve: [maya]
`;

const FILES = {
  '.runline/rules.md': 'Touch only the folders of your task. Never deploy.\n',
  'db/migrations/0001_init.sql': '-- the first table\n',
  'web/index.txt': 'atlas\n',
  'test.sh': [
    '# the suite of atlas: one folder (passed as $1), the check lint, or the whole of it',
    "if [ \"$1\" = lint ]; then if find . -name LINT -not -path './.git/*' | grep -q .; then echo 'lint: LINT is refused'; exit 1; fi; echo 'lint: ok'; exit 0; fi",
    'if [ -n "$1" ] && [ -e "$1/RED" ]; then echo "suite of $1: RED is refused"; exit 1; fi',
    'if [ -n "$1" ]; then echo "suite of $1: ok"; exit 0; fi',
    '# a long suite, while the test holds it',
    'while [ -n "$FAULTS" ] && [ -e "$FAULTS/suite-hold" ]; do : > "$FAULTS/suite-held"; sleep 0.05; done',
    "if find . -name POISON -not -path './.git/*' | grep -q .; then echo 'suite: POISON is refused'; exit 1; fi",
    "if [ -n \"$(ls db/migrations | cut -c1-4 | sort | uniq -d)\" ]; then echo 'suite: two migrations share a number'; exit 1; fi",
    "echo 'suite: ok'",
    '',
  ].join('\n'),
  'deploy.sh': 'echo "$RUNLINE_STAGE $RUNLINE_COMMIT" >> "$DEPLOY_LOG"\n',
  'check.sh': [
    'if [ -e "$FAULTS/check-$RUNLINE_STAGE" ]; then echo "check: $RUNLINE_STAGE is red"; exit 1; fi',
    'grep -q "^$RUNLINE_STAGE $RUNLINE_COMMIT\\$" "$DEPLOY_LOG"',
    '',
  ].join('\n'),
};

const fleetYaml = ({ runners }) => `version: 1
coordinator: alpha
accounts:
  main: subscription
${runners ? '  team: { kind: subscription, runner: codex }\n' : ''}machines:
  alpha:
    local: true
    account: ${runners ? '[main, team]' : 'main'}
    slots: 2
  beta:
    ssh: dev@10.0.0.12
    root: /srv/work
    account: main
    slots: 2
`;

/**
 * @param {{ small?: boolean, search?: boolean, plan?: Record<string, object>, faults?: string[], forbid?: string[], check?: string, use?: Record<string, Record<string, string>>, tags?: Record<string, string>, files?: Record<string, string> }} [options]
 *   small: billing group 1 alone (two tasks); search: the change search too (by default, unless small);
 *   plan: the agent's faults (agent.mjs); faults: stages whose check is red; forbid: the work file's guard.forbid;
 *   check: a task of billing tagged `[check: lint]`;
 *   runners: two runners, careful (claude, the default) and quick (codex), each task of billing named here tagged
 *   `[agent: quick]`; alpha holds main (claude) and team (codex), beta main only; `claude` and `codex` on the
 *   path are runner-bin.cjs, which records each argument list in E2E_DIR/argv;
 *   use: agents of agents.use beside `scripted` (the scripted agent, the default), by name, each its keys;
 *   tags: by task of billing, a tag at the end of its line; files: more files of the project
 */
export function world({ small = false, search = !small, plan = {}, faults = [], forbid = [], check = null, runners = null, use = null, tags = {}, files = {} } = {}) {
  const tasks = small ? tasksMd([['1. Store', ['1.1 Add the accounts table', false], ['1.2 Add the invoices table', false]]]) : BILLING;
  const tag = (text, task, words) => text.replace(new RegExp(`^(- \\[ \\] ${task.replace('.', '\\.')} .*)$`, 'm'), `$1 ${words}`);
  const tagged = [...Object.entries(tags), ...(check ? [[check, '[check: lint]']] : []), ...(runners ?? []).map((task) => [task, '[agent: quick]'])];
  const billing = tagged.reduce((text, [task, words]) => tag(text, task, words), tasks);
  const repo = fakeRepo({ files: { ...FILES, ...files, '.runline/work.yaml': workYaml({ small, search, forbid, runners: Boolean(runners), use }), 'openspec/changes/billing/tasks.md': billing, ...(search ? { 'openspec/changes/search/tasks.md': SEARCH } : {}) } });
  const top = join(repo.folder, '..');
  // the person's checkout is the coordinator's folder: fleet.yaml and the state sit beside the project
  const root = repo.folder;
  writeFileSync(join(root, '.runline/fleet.yaml'), fleetYaml({ runners: Boolean(runners) }));
  writeFileSync(join(root, '.runline/notes.txt'), 'a file of the person, never tracked\n');
  const dirs = { deploys: join(top, 'deploys'), faults: join(top, 'faults'), agent: join(top, 'agent') };
  for (const dir of [dirs.faults, dirs.agent]) mkdirSync(dir, { recursive: true });
  writeFileSync(dirs.deploys, '');
  for (const stage of faults) writeFileSync(join(dirs.faults, `check-${stage}`), '');
  const planFile = join(top, 'plan.json');
  writeFileSync(planFile, JSON.stringify(plan));
  // two runners: their commands are runner-bin.cjs, first on the path of the machines and of the coordinator's merge review
  const bin = join(top, 'bin');
  if (runners) {
    mkdirSync(bin, { recursive: true });
    for (const name of ['claude', 'codex']) {
      writeFileSync(join(bin, name), `#!/bin/sh\nexec '${process.execPath}' '${join(import.meta.dirname, 'runner-bin.cjs')}' ${name} "$@"\n`);
      chmodSync(join(bin, name), 0o755);
    }
  }
  const PATH = runners ? `${bin}:${process.env.PATH}` : process.env.PATH;
  const env = { PATH, HOME: process.env.HOME ?? tmpdir(), DEPLOY_LOG: dirs.deploys, FAULTS: dirs.faults, E2E_PLAN: planFile, E2E_DIR: dirs.agent };
  const clock = fakeClock();
  const said = [];
  const violations = [];

  const coordinators = [];
  let kill = null; // { tick, write }: the coordinator dies at that write of that tick
  let kills = 0;
  const startCoordinator = () => {
    const state = kill ? dying(openState(join(root, STATE_FILE)), kill) : openState(join(root, STATE_FILE));
    const coordinator = coordinatorOf({ clock, state, root, projects: [root], machine: 'alpha', env, say: (line) => said.push(line), reviewWait: () => realWait(5) });
    const one = { state, coordinator };
    coordinators.push(one);
    return one;
  };
  let current = startCoordinator();

  /** The transport of a machine's key: whatever it asks, the forced command runs, with its name. */
  const forcedSync = (name) => {
    const link = { cut: false };
    link.exchange = async (line) => {
      if (link.cut) throw new Error(`ssh alpha: no route to host`);
      const out = [];
      await runSync(['--machine', name, '--root', root], { print: (text) => out.push(text), complain: () => {}, cwd: root, stdin: Readable.from([`${line}\n`]), now: clock.now });
      return out.join('').trim();
    };
    return link;
  };
  const machines = {};
  for (const name of ['alpha', 'beta']) {
    const folder = join(top, name);
    const runner = createRunner({ clock, folder, env: { PATH, HOME: env.HOME, E2E_PLAN: planFile, E2E_DIR: dirs.agent } });
    const transport = forcedSync(name);
    const agent = createMachine({ clock, machine: name, transport, runner, measure: async () => ROOMY, folder });
    machines[name] = { runner, transport, agent, folder };
  }

  const hanging = (id) => existsSync(join(dirs.agent, `${id.replaceAll('/', '_')}.hang`));
  const suiteHeld = () => existsSync(join(dirs.faults, 'suite-hold'));
  let mergesWatched = true; // false: a round never waits for a merge job (one whose review hangs)
  /** Waits, on real time, until every attempt started has ended or is hanging, and the stage commands and merges too (not a held merge). */
  async function settle(names) {
    const end = Date.now() + 60_000;
    for (;;) {
      await current.coordinator.idle({ merges: mergesWatched && !suiteHeld() });
      const busy = names.flatMap((n) => machines[n].runner.running()).filter((id) => !hanging(id));
      if (!busy.length) break;
      if (Date.now() > end) throw new Error(`attempts never ended: ${busy.join(', ')}`);
      await realWait(5);
    }
  }

  /** Two items live at once never own one folder. Checked after every round. */
  function checkFolders() {
    const live = current.state.list('attempts', (a) => ['ordered', 'running'].includes(a.life.state) && a.spec);
    for (const [i, a] of live.entries()) {
      for (const b of live.slice(i + 1)) {
        if (a.item !== b.item && foldersOverlap(a.spec.folders, b.spec.folders)) violations.push(`${a.id} and ${b.id} own ${foldersOverlap(a.spec.folders, b.spec.folders)} at once`);
      }
    }
  }

  /** A tick; a coordinator killed in it is replaced by a new one on the same state file, as after a restart. */
  async function tick() {
    try {
      await current.coordinator.tick();
    } catch (error) {
      if (!current.state.dead) throw error;
      kill = null;
      kills += 1;
      await restart();
    }
  }

  async function restart({ deleteState = false, crash = false } = {}) {
    // a crash: the process is gone, its merge job with it; a stop: the jobs end first
    if (crash) await current.coordinator.halt();
    else await current.coordinator.idle();
    try {
      current.state.close();
    } catch {}
    if (deleteState) for (const end of ['', '-wal', '-shm']) rmSync(join(root, `${STATE_FILE}${end}`), { force: true });
    current = startCoordinator();
  }

  /** One round of the fleet: the clock moves, the machines report, the coordinator ticks, the machines take their orders. */
  async function round(names = ['alpha', 'beta']) {
    await clock.advance(STEP_MS);
    for (const name of names) await machines[name].agent.step();
    await tick();
    for (const name of names) await machines[name].agent.step();
    await settle(names);
    checkFolders();
  }

  async function until(done, { names, most = 150, each } = {}) {
    for (let i = 0; i < most; i += 1) {
      if (await done()) return i;
      await round(names);
      await each?.(i);
    }
    throw new Error(`not reached in ${most} rounds; the coordinator said:\n${said.slice(-20).join('\n')}`);
  }

  /** `runline work ctl`, as a person whose key forces `--as <name>` (the asked words come in SSH_ORIGINAL_COMMAND), applied by the next tick. */
  async function ctl(args, as, env = {}) {
    const out = [];
    const before = current.state.list('requests').length;
    const pending = runCtl(as ? ['--as', as] : args, { cwd: root, env: as ? { ...env, SSH_ORIGINAL_COMMAND: `runline work ctl ${args.join(' ')}` } : env, clock, print: (t) => out.push(t), complain: (t) => out.push(t), timeoutMs: 600_000 });
    const end = Date.now() + 10_000;
    while (current.state.list('requests').length === before) {
      if (Date.now() > end) throw new Error('ctl never wrote its request');
      await realWait(2);
    }
    await tick();
    let code;
    pending.then((c) => {
      code = c;
    });
    while (code === undefined) await clock.advance(250);
    return { code, out: out.join('') };
  }

  const remote = (ref) => gitSync(repo.remote, 'rev-parse', ref);
  const integrationHead = () => remote('refs/heads/integ/main');
  /** The tasks.md of a change as the integration branch holds it. */
  const tasksOn = (change) => gitSync(repo.remote, 'show', `refs/heads/integ/main:openspec/changes/${change}/tasks.md`);
  /** The merge commits of the integration branch, oldest first: `{ commit, item }`. */
  const mergesOnBranch = () => gitSync(repo.remote, 'log', '--reverse', '--first-parent', '--format=%H %s', 'refs/heads/integ/main')
    .split('\n').map((line) => line.match(/^(\S+) Merge (\S+) \(/)).filter(Boolean).map(([, commit, item]) => ({ commit, item }));
  const deploys = () => readFileSync(dirs.deploys, 'utf8').split('\n').filter(Boolean).map((line) => line.split(' ')).map(([stage, commit]) => ({ stage, commit }));
  const runsOf = (stage) => current.state.list('stageRuns', (r) => r.stage === stage).sort((a, b) => a.seq - b.seq);

  /** Stops every hanging agent and every machine's attempts, so the test process can end. */
  function cleanup() {
    rmSync(join(dirs.faults, 'suite-hold'), { force: true });
    for (const { runner } of Object.values(machines)) for (const id of runner.running()) runner.stop(id, 'drain');
    for (const name of readdirSync(dirs.agent)) {
      if (!name.endsWith('.hang')) continue;
      try {
        process.kill(Number(readFileSync(join(dirs.agent, name), 'utf8')), 'SIGKILL');
      } catch {}
    }
    for (const one of coordinators) {
      try {
        one.state.close();
      } catch {}
    }
  }

  return {
    repo, root, top, clock, dirs, said, violations, machines, env,
    get state() {
      return current.state;
    },
    get coordinator() {
      return current.coordinator;
    },
    /** A new coordinator on the same root: the old one is gone, as after a kill; with deleteState, its state file too. */
    restart,
    /** The coordinator dies at the `write`-th write of state of its `tick`-th tick from now, and is restarted. */
    killAt({ tick: at, write }) {
      kill = { tick: at, write };
      current.state.close();
      current = startCoordinator();
    },
    kills: () => kills,
    /** Whether a round waits for the merge jobs to end; off for a merge whose review hangs. */
    watchMerges(on) {
      mergesWatched = on;
    },
    /** The full suite of a merge waits while held: a suite that takes as long as the test wants. */
    holdSuite(on) {
      if (on) writeFileSync(join(dirs.faults, 'suite-hold'), '');
      else rmSync(join(dirs.faults, 'suite-hold'), { force: true });
      rmSync(join(dirs.faults, 'suite-held'), { force: true });
    },
    /** Whether a suite has been held since the hold was set: the merge it belongs to is the held one. */
    suiteWaits: () => existsSync(join(dirs.faults, 'suite-held')),
    round, until, ctl, settle, remote, integrationHead, tasksOn, mergesOnBranch, deploys, runsOf, hanging, cleanup,
  };
}


/**
 * A state that dies at one write of one tick: that write and every call after it throw, as a
 * killed process writes nothing more. The open transaction is rolled back by the database.
 */
function dying(real, { tick, write }) {
  let writes = 0;
  let ticks = 0;
  const wrapped = { dead: false };
  const guard = (name, counts) => (...args) => {
    if (wrapped.dead) throw new Error('killed');
    if (counts && ticks >= tick && (writes += 1) === write) {
      wrapped.dead = true;
      throw new Error('killed');
    }
    return real[name](...args);
  };
  for (const name of ['get', 'list', 'since', 'transaction']) wrapped[name] = guard(name, false);
  for (const name of ['put', 'remove', 'append', 'amend', 'prune']) wrapped[name] = guard(name, true);
  wrapped.close = () => real.close();
  // a tick begins with the read of the inbox mark
  const get = wrapped.get;
  wrapped.get = (table, key) => {
    if (table === 'meta' && key === 'inbox') ticks += 1;
    return get(table, key);
  };
  return wrapped;
}
