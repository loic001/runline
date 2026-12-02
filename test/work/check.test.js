// `runline work check`: reads both files, prints every problem or what was read. Starts nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { workMain } from '../../src/work/cli.js';
import { workplace } from '../places.js';
import { fixtures } from './fixtures.js';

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
  guard      removes PAYMENT_*, CLOUD_TOKEN from the environment of agents
             blocks api.payments.example
             protects .runline/, openspec/config.yaml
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

What would be done:
  queued     the open tasks of billing, then search, in that order
  machines   alpha (16 slots) and laptop (3 slots) would take them, 19 agents at once at most; viewer is shown only
  Which tasks are open, and which machine takes which, cannot be said yet: the queue and
  the placement are not built (groups 2 and 3 of the plan).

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
  assert.match(got.out, /  queued {5}the open tasks of billing, then search, in that order\n {2}machines {3}none would take them: no machine has slots, and no coordinator is named\n/);
  assert.match(got.out, /Both files are valid\. Nothing was started\.\n$/);
  const idle = await check(place(t, { work: WORK['ok-nothing-to-run'], fleet: FLEET['ok-blocks'] }));
  assert.match(idle.out, /  queued {5}nothing: run lists no change\n {2}machines {3}laptop \(256 slots\) would take them, 256 agents at once at most; alpha is shown only\n/);
});

test('every problem of both files is printed at once, with file, line, key and nearest key; it ends with 1', async (t) => {
  const root = place(t, { work: WORK['no-many-at-once'], fleet: FLEET['no-many-at-once'] });
  const got = await check(root);
  assert.equal(got.code, 1);
  assert.equal(got.out, '');
  assert.equal(got.err, `.runline/work.yaml:7  agents.timeLimit: takes a time with its unit, as 90m or 2h: a number alone has no unit (m for minutes, h for hours)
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
  assert.ok(!/4f9a8b|sk-live/.test(got.err), 'no secret is printed');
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

test('it starts nothing and writes nothing: the folder is as it was, and its code can only read', async (t) => {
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
  const imports = (file) => [...readFileSync(join(src, file), 'utf8').matchAll(/from '([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(imports('work/check.js').filter((name) => name.startsWith('node:')).sort(), ['node:fs/promises', 'node:path', 'node:util']);
  for (const file of readdirSync(join(src, 'work/core'))) assert.deepEqual(imports(`work/core/${file}`).filter((name) => !name.startsWith('./')), [], `work/core/${file} is pure`);
  assert.deepEqual(imports('hosts/config.js').filter((name) => name.startsWith('node:')).sort(), ['node:fs/promises', 'node:path']);
  assert.doesNotMatch(readFileSync(join(src, 'work/check.js'), 'utf8'), /writeFile|mkdir|spawn|exec|unlink|rename|createServer|fetch\(/);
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
