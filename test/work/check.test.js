// `runline work check`: reads both files, prints every problem or what was read. Starts nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { workMain } from '../../src/work/cli.js';
import { workplace } from '../places.js';
import { describeFleet, describePlan, describeWork, readWork } from '../../src/work/core/index.js';
import { readFleet } from '../../src/hosts/config.js';
import { SECRET_PARTS, fixtures } from './fixtures.js';

const BIN = join(import.meta.dirname, '../../bin/runline.js');
const WORK = Object.fromEntries(fixtures('work').map((f) => [f.name.replace('.yaml', ''), f.text]));
const FLEET = Object.fromEntries(fixtures('fleet').map((f) => [f.name.replace('.yaml', ''), f.text]));

function place(t, { work, fleet, hosts } = {}) {
  const root = workplace(t).folder('project');
  mkdirSync(join(root, '.runline'));
  if (work) writeFileSync(join(root, '.runline/work.yaml'), work);
  if (fleet) writeFileSync(join(root, '.runline/fleet.yaml'), fleet);
  if (hosts) writeFileSync(join(root, 'runline.hosts.json'), hosts);
  return root;
}
async function check(root, ...args) {
  const out = [];
  const err = [];
  const code = await workMain(['check', ...args], { print: (text) => out.push(text), complain: (text) => err.push(text), cwd: root, hostname: 'box' });
  return { code, out: out.join(''), err: err.join('') };
}
const everything = (dir) => readdirSync(dir, { recursive: true }).sort().map((name) => `${name} ${statSync(join(dir, name)).mtimeMs} ${statSync(join(dir, name)).size}`);

test('a good pair: what was read, the changes in order, the machines with slots, and 0', async (t) => {
  const root = place(t, { work: WORK['ok-whole'], fleet: FLEET['ok-whole'] });
  const got = await check(root);
  assert.deepEqual([got.code, got.err], [0, '']);
  assert.equal(got.out, `.runline/work.yaml: read. Project atlas; finished work is merged into integ/main.
  run        billing, then search
             search 4.2 waits for billing 2.4
  people     Ada, Linus
  tests      full: npm test
             packages/db: npm test -w db
  owners     billing 2: packages/db, apps/api/src/billing
  numbered   migrations: packages/db/migrations/NNNN_*.sql
  agents     rules .runline/rules.md, 2h at most for one attempt, 3 attempts for a task
             agent: claude -p {text} --output-format stream-json --verbose
  guard      removes PAYMENT_*, CLOUD_TOKEN from the environment of agents
             names api.payments.example to block: not enforced yet, agents can reach it
             refuses in ctl: retry deploy
             protects .runline/, openspec/config.yaml
  release    production: the newest merge, approved by Ada, deployed by npm run deploy, checked by npm run check for 10m, back by npm run rollback
  defaults applied: none, every section is written

.runline/fleet.yaml: read. 3 machines; the coordinator is alpha.
  accounts   main (subscription), spare (api-key, 400 USD a month at most)
  alpha      16 slots, account main, over ssh dev@10.0.0.11 in /srv/atlas
             takes nothing above a load of 28, under 16GB of memory free, under 20% of the disk free
  laptop     3 slots, account main, this machine
             only on-power, awake
  viewer     shown only: no slots, never given work; over ssh dev@10.0.0.12 in /srv/atlas
  defaults applied:
    machines.alpha.runline   the runline command of that machine
    machines.alpha.only      always: it may work whenever it answers
    machines.laptop.limits   none written
    machines.viewer.runline  the runline command of that machine
    machines.viewer.slots    none: shown on the page, never given work

What would be done now:
  start      nothing
  missing    billing has no tasks.md in this folder
             search has no tasks.md in this folder
  machines   alpha (16 slots) and laptop (3 slots) take work, 19 agents at once at most; viewer is shown only
  The tasks are read in this folder; the coordinator reads them on integ/main. Here a machine
  takes work by its slots; when it runs, by its load and memory too.

Both files are valid. Nothing was started.
`);
});

test('the smallest pair: the defaults applied are named, and without a coordinator no machine takes work', async (t) => {
  const got = await check(place(t, { work: WORK['ok-smallest'], fleet: FLEET['ok-smallest'] }));
  assert.deepEqual([got.code, got.err], [0, '']);
  assert.match(got.out, /  defaults applied:\n    people {12}nobody: no task waits for a person by name\n    tests\.folders {5}none: only the full suite is known\n/);
  assert.match(got.out, /    agents\.timeLimit {2}2h\n    agents\.attempts {3}3\n/);
  assert.match(got.out, /    guard\.protect {5}\.runline\/\n/);
  assert.match(got.out, /\.runline\/fleet\.yaml: read\. 1 machine; no coordinator\.\n {2}laptop {5}shown only: no slots, never given work; this machine\n/);
  assert.match(got.out, / {2}machines {3}none takes work: no machine has slots, and no coordinator is named\n/);
  assert.match(got.out, /Both files are valid\. Nothing was started\.\n$/);
  const idle = await check(place(t, { work: WORK['ok-nothing-to-run'], fleet: FLEET['ok-blocks'] }));
  assert.match(idle.out, /  queued {5}nothing: run lists no change\n {2}machines {3}laptop \(256 slots\) take work, 256 agents at once at most; alpha is shown only\n/);
});

test('with the tasks of the folder: what starts now and on which machine, what waits and why, and still nothing started (1.4b)', async (t) => {
  const work = `version: 1
project: atlas
integration: integ/main
run:
  - billing
  - change: search
    waits: { "1.1": billing 1.2 }
  - payments
people: [maya]
tests: { full: npm test }
owners:
  billing:
    "1": [db]
    "2": [web]
    "3": [db/migrations]
    "4": [docs]
`;
  const fleet = 'version: 1\ncoordinator: alpha\naccounts:\n  main: subscription\nmachines:\n  alpha: { ssh: dev@10.0.0.11, root: /srv/atlas, account: main, slots: 1 }\n  laptop: { local: true, account: main, slots: 1 }\n';
  const root = place(t, { work, fleet });
  const tasks = (change, text) => {
    mkdirSync(join(root, 'openspec/changes', change), { recursive: true });
    writeFileSync(join(root, 'openspec/changes', change, 'tasks.md'), text);
  };
  tasks('billing', '## 1. Store\n\n- [x] 1.0 Add the folder\n- [ ] 1.1 Add the accounts table\n- [ ] 1.2 Add the invoices table\n\n## 2. Page\n\n- [ ] 2.1 Show the invoices\n- [ ] 2.2 Ask maya for the wording\n\n## 3. Numbers\n\n- [ ] 3.1 Add a migration\n\n## 4. Docs\n\n- [ ] 4.1 Write the guide\n');
  tasks('search', '## 1. Index\n\n- [ ] 1.1 Index the accounts\n- [ ] 1.2 Rank the results\n');
  const before = everything(root);
  const got = await check(root);
  assert.deepEqual([got.code, got.err], [0, '']);
  assert.match(got.out, new RegExp(`What would be done now:
  start      billing 1\\.1 on alpha
             billing 2\\.1 on laptop
  waiting    billing 1\\.2: after billing 1\\.1, the task before it
             search 1\\.1: after billing 1\\.2, which it waits for
             billing 3\\.1: its folder db/migrations is taken by billing 1\\.1
             billing 4\\.1: no slot is free
             search 1\\.2: after search 1\\.1, the task before it
  person     billing 2\\.2 waits for a person: names maya
  missing    payments has no tasks\\.md in this folder
  machines   alpha \\(1 slot\\) and laptop \\(1 slot\\) take work, 2 agents at once at most
  The tasks are read in this folder; the coordinator reads them on integ/main\\. Here a machine
  takes work by its slots; when it runs, by its load and memory too\\.
`));
  assert.deepEqual(everything(root), before, 'nothing was written');
});

test('two groups that can run together with touching task lines: a warning that names the lines, and still 0', async (t) => {
  const work = 'version: 1\nproject: atlas\nintegration: integ/main\nrun: [billing, search]\ntests: { full: npm test }\nowners:\n  billing:\n    "1": [db]\n    "2": [web]\n    "3": [db/migrations]\n';
  const root = place(t, { work, fleet: FLEET['ok-whole'] });
  for (const [change, text] of Object.entries({
    // 1.2 and 2.1 touch, groups 1 and 2 run together; so do 2.1 and 3.1; 3.1 and 1.3 touch, but db/migrations is inside db: never together
    billing: '# Tasks\n\n- [ ] 1.1 Add the accounts table\n- [ ] 1.2 Add the invoices table\n- [ ] 2.1 Show the invoices\n- [ ] 3.1 Add a migration\n- [ ] 1.3 Index the invoices\n',
    // no owners: one line of work, task after task, so nothing runs together
    search: '- [ ] 1.1 Index\n- [ ] 2.1 Rank\n',
  })) {
    mkdirSync(join(root, 'openspec/changes', change), { recursive: true });
    writeFileSync(join(root, 'openspec/changes', change, 'tasks.md'), text);
  }
  const got = await check(root);
  assert.deepEqual([got.code, got.err], [0, '']);
  const warnings = got.out.split('\n').filter((line) => line.startsWith('Warning: '));
  assert.deepEqual(warnings, [
    'Warning: openspec/changes/billing/tasks.md:4 and :5, tasks 1.2 and 2.1 touch, and their groups can run together: two ticks merged at once conflict. Put a line between them (docs/work.md, "Writing tasks.md").',
    'Warning: openspec/changes/billing/tasks.md:5 and :6, tasks 2.1 and 3.1 touch, and their groups can run together: two ticks merged at once conflict. Put a line between them (docs/work.md, "Writing tasks.md").',
  ]);
  assert.match(got.out, /Both files are valid\. Nothing was started\.\n$/);
});

test('every problem of both files is printed at once, with file, line, key and nearest key; it ends with 1', async (t) => {
  const root = place(t, { work: WORK['no-many-at-once'], fleet: FLEET['no-many-at-once'] });
  const got = await check(root);
  assert.equal(got.code, 1);
  assert.equal(got.out, '');
  assert.equal(got.err, `.runline/work.yaml:7  agents.timeLimit: takes a time with its unit, as 90m or 2h: a number alone has no unit (s for seconds, m for minutes, h for hours)
.runline/work.yaml:8  agents.attemps: runline does not know this key, did you mean attempts?
.runline/work.yaml:10  guard.blockHost: runline does not know this key, did you mean blockHosts?
.runline/work.yaml:11  guard.removeEnv[1]: this has the shape of a secret (a key, a token, a password): no secret goes in this file, name the environment variable or the file that holds it
.runline/work.yaml:12  machine: machines go in .runline/fleet.yaml, which serves every project: the file of a project names none
.runline/fleet.yaml:2  project: a project is named in its own .runline/work.yaml: the fleet file names none, so one fleet serves many projects
.runline/fleet.yaml:4  accounts.spare.monthlyCap: takes an amount with its currency, as 400 USD: a number alone has no unit (USD, what the usage is counted in)
.runline/fleet.yaml:7  machines.alpha.ssh: takes user@host or a host: letters, digits, dots, dashes, no space, quote or shell character
.runline/fleet.yaml:9  machines.alpha.slot: runline does not know this key, did you mean slots?
.runline/fleet.yaml:10  machines.alpha.account: this has the shape of a secret (a key, a token, a password): no secret goes in this file, name the environment variable or the file that holds it

10 problems: 5 in .runline/work.yaml, 5 in .runline/fleet.yaml. Nothing was started.
`);
  assert.ok(!SECRET_PARTS.some((part) => got.err.includes(part)), 'no secret is printed');
});

test('one file refused: the other is still told, and it ends with 1', async (t) => {
  const got = await check(place(t, { work: WORK['ok-smallest'], fleet: FLEET['no-key-misspelled-machine'] }));
  assert.equal(got.code, 1);
  assert.match(got.out, /^\.runline\/work\.yaml: read\. Project atlas/);
  assert.doesNotMatch(got.out, /fleet\.yaml: read|What would be done|valid/);
  assert.equal(got.err, '.runline/fleet.yaml:5  machines.laptop.slot: runline does not know this key, did you mean slots?\n\n1 problem in .runline/fleet.yaml: no work is placed on any machine until it is read. Nothing was started.\n');
  const other = await check(place(t, { work: WORK['no-key-misspelled'], fleet: FLEET['ok-smallest'] }));
  assert.equal(other.code, 1);
  assert.match(other.out, /^\.runline\/fleet\.yaml: read\. 1 machine/);
  assert.match(other.err, /\n1 problem in \.runline\/work\.yaml: this project is stopped until it is read\. Nothing was started\.\n$/);
});

test('a file that is not there is a problem, with what writes it; the old machines file is named', async (t) => {
  const none = await check(place(t));
  assert.equal(none.code, 1);
  assert.equal(none.err, `.runline/work.yaml does not exist: \`runline work init\` writes it
.runline/fleet.yaml does not exist: \`runline work init\` writes it

2 problems: 1 in .runline/work.yaml, 1 in .runline/fleet.yaml. Nothing was started.
`);
  const old = await check(place(t, { work: WORK['ok-smallest'], hosts: '[{ "name": "laptop", "local": true }]' }));
  assert.equal(old.code, 1);
  assert.match(old.err, /^\.runline\/fleet\.yaml does not exist: runline\.hosts\.json is the old format of the machines file: it is still read, and no work is placed from it\. `runline work init` converts it to \.runline\/fleet\.yaml\.\n/);
});

test('it reads the folder given by --root, and refuses what it does not know', async (t) => {
  const root = place(t, { work: WORK['ok-smallest'], fleet: FLEET['ok-smallest'] });
  const elsewhere = workplace(t).folder('elsewhere');
  assert.equal((await check(elsewhere, '--root', root)).code, 0);
  assert.equal((await check(elsewhere)).code, 1);
  const odd = await check(root, '--fix');
  assert.deepEqual([odd.code, odd.out], [2, '']);
  assert.match(odd.err, /--fix/);
  assert.match((await check(root, '--help')).out, /runline work check/);
});

test('it starts no work and writes nothing: the folder is as it was, and all it runs is two questions to git', async (t) => {
  const root = place(t, { work: WORK['ok-whole'], fleet: FLEET['ok-whole'], hosts: '[]' });
  const before = everything(root);
  await check(root);
  writeFileSync(join(root, '.runline/work.yaml'), WORK['no-many-at-once']);
  const changed = everything(root);
  await check(root);
  assert.deepEqual(everything(root), changed);
  assert.notDeepEqual(before, changed);
  // What check loads: the readers, and from Node only what reads files and arguments.
  const src = join(import.meta.dirname, '../../src');
  const source = (file) => readFileSync(join(src, file), 'utf8');
  const imports = (file) => [...source(file).matchAll(/from '([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(imports('work/check.js').filter((name) => name.startsWith('node:')).sort(), ['node:fs/promises', 'node:path', 'node:util']);
  assert.deepEqual(imports('hosts/read.js'), ['node:fs', 'node:fs/promises']);
  assert.deepEqual([...source('work/check.js').matchAll(/import \{([^}]*)\} from 'node:fs\/promises'/g)].map((m) => m[1].trim()), ['lstat'], 'of the files, check asks only whether one is there');
  assert.deepEqual(imports('hosts/config.js').filter((name) => name.startsWith('node:')).sort(), ['node:fs/promises', 'node:path']);
  assert.doesNotMatch(source('work/check.js') + source('hosts/read.js'), /writeFile|mkdir|spawn|exec|unlink|rename|createServer|fetch\(/);
  // The one program it starts is git, asked two things that write nothing.
  assert.deepEqual([...source('work/check.js').matchAll(/\bgit\(root, (\[[^\]]*\])/g)].map((m) => m[1]), ["['ls-files', '--error-unmatch', '--', FLEET_FILE]", "['remote']"]);
});

test('a fleet file tracked by git in a repository that has a remote: a warning, not an error', async (t) => {
  const root = place(t, { work: WORK['ok-smallest'], fleet: FLEET['ok-whole'] });
  const git = (...args) => execFileSync('git', ['-C', root, '-c', 'user.name=Ada', '-c', 'user.email=ada@atlas.example', ...args], { stdio: 'pipe' });
  const WARNING = /\nNote: \.runline\/fleet\.yaml is tracked by git, and this repository has a remote: the addresses of your machines go wherever it is pushed\.\n\nBoth files are valid\. Nothing was started\.\n$/;
  git('init', '-q');
  git('add', '.runline/work.yaml');
  git('remote', 'add', 'origin', 'git@git.atlas.example:atlas/atlas.git');
  let got = await check(root);
  assert.equal(got.code, 0);
  assert.doesNotMatch(got.out, /Note:/, 'not tracked');
  git('add', '.runline/fleet.yaml');
  got = await check(root);
  assert.deepEqual([got.code, got.err], [0, '']);
  assert.match(got.out, WARNING);
  git('remote', 'remove', 'origin');
  assert.doesNotMatch((await check(root)).out, /Note:/, 'tracked, and no remote: it goes nowhere');
  // refused, it is still said
  git('remote', 'add', 'origin', 'git@git.atlas.example:atlas/atlas.git');
  writeFileSync(join(root, '.runline/fleet.yaml'), FLEET['no-key-misspelled-machine']);
  got = await check(root);
  assert.equal(got.code, 1);
  assert.match(got.err, /\nNote: \.runline\/fleet\.yaml is tracked by git, and this repository has a remote/);
});

test('protect written empty is read, and check says in words that .runline/ is then not protected', async (t) => {
  const got = await check(place(t, { work: WORK['ok-protect-none'], fleet: FLEET['ok-smallest'] }));
  assert.equal(got.code, 0);
  assert.match(got.out, /  guard {6}protects nothing: \.runline\/ is not protected, an agent can change this file and the rules it is given\n/);
  const other = `${WORK['ok-smallest']}guard: { protect: [openspec/config.yaml] }\n`;
  assert.match((await check(place(t, { work: other, fleet: FLEET['ok-smallest'] }))).out, /  guard {6}protects openspec\/config\.yaml\n {13}\.runline\/ is not protected, an agent can change this file and the rules it is given\n/);
  for (const written of ['.runline/', '.runline', './.runline/']) {
    assert.doesNotMatch((await check(place(t, { work: `${WORK['ok-smallest']}guard: { protect: [${written}] }\n`, fleet: FLEET['ok-smallest'] }))).out, /not protected/, written);
  }
});

test('a file longer than 256 KB is not read, and what is printed never holds a control character', async (t) => {
  const long = await check(place(t, { work: `${WORK['ok-smallest']}${'# x\n'.repeat(70_000)}`, fleet: FLEET['ok-smallest'] }));
  assert.equal(long.code, 1);
  assert.match(long.err, /^\.runline\/work\.yaml is longer than 256 KB: it is not read\n/);
  // the readers refuse control characters; the words of the report are cleaned all the same
  const work = readWork(WORK['ok-whole']).work;
  const fleet = readFleet(FLEET['ok-whole']).fleet;
  const bell = '\x1b[2J\x07\u2028\x9b';
  work.project = `atlas${bell}`;
  work.people = [`Ada${bell}`];
  work.tests.full = `npm test${bell}`;
  work.run[0].change = `billing${bell}`;
  fleet.coordinator = `alpha${bell}`;
  fleet.machines[0].name = `alpha${bell}`;
  fleet.machines[0].ssh = `dev@10.0.0.11${bell}`;
  const said = [...describeWork(work, [{ key: `k${bell}`, value: `v${bell}` }], '.runline/work.yaml'), ...describeFleet(fleet, [], '.runline/fleet.yaml'), ...describePlan(work, fleet, {})].join('\n');
  assert.doesNotMatch(said, /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2028\u2029]/);
  assert.match(said, /Project atlas\?\[2J\?\?\?;/);
});

test('from the terminal', (t) => {
  const root = place(t, { work: WORK['ok-smallest'], fleet: FLEET['ok-whole'] });
  const good = spawnSync(process.execPath, [BIN, 'work', 'check'], { cwd: root, encoding: 'utf8', timeout: 20_000 });
  assert.deepEqual([good.status, good.stderr], [0, '']);
  assert.match(good.stdout, /Both files are valid\. Nothing was started\.\n$/);
  writeFileSync(join(root, '.runline/fleet.yaml'), FLEET['no-project-here']);
  const bad = spawnSync(process.execPath, [BIN, 'work', 'check', '--root', root], { encoding: 'utf8', timeout: 20_000 });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /fleet\.yaml:2 {2}project: a project is named in its own/);
});

test('a pipe in the place of one of the files does not hang check: it is said not to be a regular file', async (t) => {
  for (const file of ['.runline/work.yaml', '.runline/fleet.yaml', 'runline.hosts.json']) {
    const root = place(t, { work: file.endsWith('work.yaml') ? null : WORK['ok-smallest'], fleet: file.endsWith('fleet.yaml') || file.endsWith('json') ? null : FLEET['ok-smallest'] });
    execFileSync('mkfifo', [join(root, file)]);
    const got = await Promise.race([check(root), new Promise((_, reject) => setTimeout(() => reject(new Error(`${file}: check hangs`)), 3000).unref())]);
    assert.equal(got.code, 1, file);
    if (!file.endsWith('json')) assert.match(got.err, new RegExp(`^${file.replaceAll('.', '\\.')} is not a regular file: it is not read\n`, 'm'), file);
    else assert.match(got.err, /fleet\.yaml does not exist: /, 'the old file is not opened to say that it is there');
  }
});

test('a release machine other than the coordinator is a problem: the stages run only in the coordinator\'s process', async (t) => {
  const got = await check(place(t, { work: WORK['ok-release'], fleet: FLEET['ok-release'] }));
  assert.equal(got.code, 1);
  assert.equal(got.err, ".runline/fleet.yaml:3  release: is beta, not the coordinator alpha: the deploy and check commands run in the coordinator's process, and no other machine runs them yet. Remove release, or name alpha\n\n1 problem in .runline/fleet.yaml: no work is placed on any machine until it is read. Nothing was started.\n");
  const same = await check(place(t, { work: WORK['ok-release'], fleet: FLEET['ok-release'].replace('release: beta', 'release: alpha') }));
  assert.equal(same.code, 0, same.err);
});

test('1.5: check prints the agents, the named checks, the fix rounds, the accounts per runner and the agent of each task it would start', async (t) => {
  const root = place(t, { work: WORK['ok-agents'], fleet: FLEET['ok-runners'] });
  mkdirSync(join(root, 'openspec/changes/billing'), { recursive: true });
  writeFileSync(join(root, 'openspec/changes/billing/tasks.md'), '## 1. Client [agent: codegen]\n\n- [ ] 1.1 Generate the client from the schema\n\n## 2. Invoices page [agent: quick]\n\n- [ ] 2.1 Show the invoices, and verify the list is paged [check: e2e]\n- [ ] 2.2 Round the totals [agent: careful] [check: types]\n');
  mkdirSync(join(root, 'openspec/changes/search'), { recursive: true });
  writeFileSync(join(root, 'openspec/changes/search/tasks.md'), '## 1. Index [agent: careless]\n\n- [ ] 1.1 Index the accounts\n');
  const got = await check(root);
  assert.deepEqual([got.code, got.err], [0, '']);
  assert.match(got.out, /\n  tests      full: npm test\n {13}packages\/db: npm test -w db\n {13}check e2e: npm run e2e\n {13}check types: npm run typecheck\n/);
  assert.match(got.out, /\n  agents     rules \.runline\/rules\.md, 2h at most for one attempt, 3 attempts for a task, 2 fix rounds before a failure counts\n {13}careful: claude, model opus, effort high; the default\n {13}quick: codex, model gpt-5-codex, effort low\n {13}codegen: script, runs npm run db:generate\n {13}reviews: an agent of another runner than the work's; careful when it is one\n/);
  assert.match(got.out, /\n  accounts   main \(subscription\), team \(subscription, codex\)\n  alpha      16 slots, accounts main \(claude\), team \(codex\), over ssh dev@10\.0\.0\.11 in \/srv\/runline\n/);
  assert.match(got.out, /\n  start      billing 2\.1 on alpha, agent quick\n {13}billing 1\.1 on alpha, agent codegen\n/, 'the longest chain first');
  assert.match(got.out, /\n  person     search 1\.1 waits for a person: names the agent careless, which agents\.use does not declare: openspec\/changes\/search\/tasks\.md:3\n/);
});

test('1.5: a file without agents.use prints what it printed before: no agent per task, no fix rounds', async (t) => {
  const root = place(t, { work: WORK['ok-smallest'], fleet: FLEET['ok-whole'] });
  const got = await check(root);
  assert.match(got.out, /\n  agents     no rules of the project, 2h at most for one attempt, 3 attempts for a task\n  guard/);
  assert.doesNotMatch(got.out, /fix round|reviews:/);
});

test('--project reads work.yaml in the project and fleet.yaml in the root, as the coordinator does', async (t) => {
  const fleetRoot = place(t, { fleet: FLEET['ok-whole'] });
  const project = join(fleetRoot, 'atlas');
  mkdirSync(join(project, '.runline'), { recursive: true });
  writeFileSync(join(project, '.runline/work.yaml'), WORK['ok-whole']);
  const alone = await check(fleetRoot);
  assert.equal(alone.code, 1, 'the fleet folder alone has no work.yaml');
  const both = await check(fleetRoot, '--project', 'atlas');
  assert.deepEqual([both.code, both.err], [0, '']);
  assert.match(both.out, /Both files are valid\. Nothing was started\./);
  assert.equal((await check(fleetRoot, '--project', '')).code, 2);
});
