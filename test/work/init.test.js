// `runline work init`: writes both files, every section commented, from what the folder holds.
// It never writes over a file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync, existsSync } from 'node:fs';
import { basename, join } from 'node:path';
import { readFleet } from '../../src/hosts/config.js';
import { workMain } from '../../src/work/cli.js';
import { readWork } from '../../src/work/core/index.js';
import { workplace } from '../places.js';
import { plain } from './fixtures.js';

async function run(command, root, ...args) {
  const out = [];
  const err = [];
  const code = await workMain([command, ...args], { print: (text) => out.push(text), complain: (text) => err.push(text), cwd: root, hostname: 'Box.local' });
  return { code, out: out.join(''), err: err.join('') };
}
const init = (root, ...args) => run('init', root, ...args);
const text = (root, file) => readFileSync(join(root, '.runline', file), 'utf8');

/** The same file with its commented examples written for real. */
function uncommented(yaml) {
  const out = [];
  let lead = null;
  for (const line of yaml.split('\n')) {
    const start = /^( *)# (?:people|folders|owners|numbered|agents|guard|coordinator|accounts):/.exec(line);
    if (start) lead = start[1];
    else if (lead === null || !line.startsWith(`${lead}#   `)) lead = null;
    out.push(lead === null ? line : line.replace('# ', ''));
  }
  return out.join('\n');
}

test('from a folder with changes, test scripts and an old machines file: both files, valid', async (t) => {
  const root = workplace(t).copy('config/init-folder', 'atlas-app');
  const got = await init(root);
  assert.deepEqual([got.code, got.err], [0, '']);
  assert.deepEqual(readdirSync(join(root, '.runline')).sort(), ['fleet.yaml', 'work.yaml']);

  const work = readWork(text(root, 'work.yaml'));
  assert.deepEqual(work.problems, []);
  assert.equal(work.work.project, 'atlas', 'the name of package.json, without its scope');
  assert.deepEqual(work.work.run, [{ change: 'billing', waits: [] }, { change: 'search', waits: [] }], 'changes with tasks, not the archive, not a draft without tasks');
  assert.deepEqual(plain(work.work.tests), { full: 'npm test', folders: { 'packages/db': 'npm test -w packages/db' } }, 'workspaces that have a test script');
  assert.equal(work.work.integration, 'integ/main');

  const fleet = readFleet(text(root, 'fleet.yaml'));
  assert.deepEqual(fleet.problems, []);
  assert.deepEqual(fleet.fleet.machines.map((m) => [m.name, m.local, m.ssh, m.root, m.runline, m.node, m.slots, m.work]), [
    ['laptop', true, null, null, null, null, null, false],
    ['alpha', false, 'dev@10.0.0.11', '/srv/atlas', '/opt/runline/bin/runline.js', 'node', null, false],
    ['beta', false, 'dev@10.0.0.12', '/srv/atlas', '/opt/runline/bin/runline.js', '/opt/node/bin/node', null, false],
  ]);
  assert.equal(fleet.fleet.coordinator, null);

  assert.equal(got.out, `Wrote .runline/work.yaml: project atlas, 2 changes to run (billing, search), tests: npm test.
  integration is integ/main: write the branch where finished work is merged.
  openspec/changes/Odd_Name is left out: its name is not lower case letters, digits and dashes.
Wrote .runline/fleet.yaml: 3 machines converted from runline.hosts.json (laptop, alpha, beta).
  None has slots: they are shown, and given no work until you write coordinator, accounts and slots.
  beta was read every 30 seconds: fleet.yaml reads every machine every 15 seconds.
  runline.hosts.json is no longer read now that .runline/fleet.yaml is there: remove it when you are sure.
Then: runline work check
`);
  assert.equal((await run('check', root)).code, 0, 'check accepts what init wrote');
});

test('every section is commented, and the examples in the comments are valid once written for real', async (t) => {
  const root = workplace(t).copy('config/init-folder', 'atlas-app');
  await init(root);
  const work = text(root, 'work.yaml');
  const fleet = text(root, 'fleet.yaml');
  // a sentence that names the section, then the section, written or as an example in comments
  const explained = (section) => new RegExp(`^# [A-Z].*\\(.*\\b${section}\\b.*\\).*\\n(?:#.*\\n)*#? ?${section}:`, 'm');
  for (const section of ['run', 'people', 'tests', 'owners', 'numbered', 'agents', 'guard']) assert.match(work, explained(section), `work.yaml explains ${section}`);
  for (const section of ['coordinator', 'accounts', 'machines']) assert.match(fleet, explained(section), `fleet.yaml explains ${section}`);
  for (const key of ['version', 'project', 'integration', 'full', 'folders', 'rules', 'timeLimit', 'attempts', 'removeEnv', 'blockHosts', 'protect', 'waits']) assert.match(work, new RegExp(`\\b${key}:`), key);
  for (const key of ['version', 'local', 'ssh', 'root', 'runline', 'account', 'slots', 'limits', 'only', 'monthlyCap']) assert.match(fleet, new RegExp(`\\b${key}:`), key);
  assert.match(work, /No secret goes here/);
  assert.match(fleet, /No secret goes here/);

  const whole = readWork(uncommented(work));
  assert.deepEqual(whole.problems, []);
  assert.deepEqual(whole.defaults, [], 'with its examples, the file writes every section');
  assert.deepEqual([whole.work.people, whole.work.agents.timeLimit.written, whole.work.guard.blockHosts], [['Ada', 'Linus'], '2h', ['api.payments.example']]);
  const fleetWhole = readFleet(uncommented(fleet));
  assert.deepEqual(fleetWhole.problems, []);
  assert.deepEqual([fleetWhole.fleet.coordinator, Object.keys(fleetWhole.fleet.accounts)], ['laptop', ['main', 'spare']]);
});

test('init twice: nothing is written, and it says so', async (t) => {
  const root = workplace(t).copy('config/init-folder', 'atlas-app');
  await init(root);
  writeFileSync(join(root, '.runline/work.yaml'), 'mine\n');
  const before = ['work.yaml', 'fleet.yaml'].map((file) => [text(root, file), statSync(join(root, '.runline', file)).mtimeMs]);
  const again = await init(root);
  assert.deepEqual([again.code, again.err], [0, '']);
  assert.equal(again.out, '.runline/work.yaml is already there: not written, nothing in it was changed.\n.runline/fleet.yaml is already there: not written, nothing in it was changed.\nNothing was written.\n');
  assert.deepEqual(['work.yaml', 'fleet.yaml'].map((file) => [text(root, file), statSync(join(root, '.runline', file)).mtimeMs]), before);
});

test('one file is there: the other alone is written; a link in its place is not followed', async (t) => {
  const { copy, folder } = workplace(t);
  const root = copy('config/init-folder', 'atlas-app');
  mkdirSync(join(root, '.runline'));
  writeFileSync(join(root, '.runline/fleet.yaml'), 'mine\n');
  const got = await init(root);
  assert.equal(got.code, 0);
  assert.match(got.out, /^Wrote \.runline\/work\.yaml: /);
  assert.match(got.out, /\n\.runline\/fleet\.yaml is already there: not written, nothing in it was changed\.\n/);
  assert.equal(text(root, 'fleet.yaml'), 'mine\n');
  // a dangling link named work.yaml: the file it points to is not created
  const other = copy('config/init-folder', 'linked');
  const outside = join(folder('outside'), 'target.yaml');
  mkdirSync(join(other, '.runline'));
  symlinkSync(outside, join(other, '.runline/work.yaml'));
  const linked = await init(other);
  assert.match(linked.out, /^\.runline\/work\.yaml is already there: not written/);
  assert.equal(existsSync(outside), false);
});

test('an empty folder: this machine alone, the name of the folder, and what is left to write is said', async (t) => {
  const root = workplace(t).folder('My Shop 2');
  const got = await init(root);
  assert.equal(got.code, 0);
  assert.equal(got.out, `Wrote .runline/work.yaml: project my-shop-2, no change to run, no test command.
  integration is integ/main: write the branch where finished work is merged.
  No change with a tasks.md was found in openspec/changes: list them under run.
  No test script was found in package.json: write tests.full, the file is refused without it.
Wrote .runline/fleet.yaml: this machine alone, box.
  It has no slots: it is shown, and given no work until you write coordinator, accounts and slots.
Then: runline work check
`);
  const work = readWork(text(root, 'work.yaml'));
  assert.deepEqual(work.problems.map((p) => [p.key, p.message]), [['tests.full', 'is empty: it takes a command on one line']]);
  const fleet = readFleet(text(root, 'fleet.yaml'));
  assert.deepEqual([fleet.problems, fleet.fleet.machines.map((m) => [m.name, m.local])], [[], [['box', true]]]);
  assert.deepEqual(readFleet(uncommented(text(root, 'fleet.yaml'))).fleet.coordinator, 'box');
  assert.equal(basename(root), 'My Shop 2');
});

test('an old machines file that cannot be read is not converted: fleet.yaml is not written, and why is said', async (t) => {
  const root = workplace(t).copy('config/init-folder', 'atlas-app');
  writeFileSync(join(root, 'runline.hosts.json'), '[{ "name": "alpha", "ssh": "dev@10.0.0.11; reboot", "root": "/srv/atlas", "runline": "/opt/runline.js" }]');
  const got = await init(root);
  assert.equal(got.code, 1);
  assert.match(got.out, /^Wrote \.runline\/work\.yaml: /);
  assert.equal(got.err, '.runline/fleet.yaml is not written: runline.hosts.json cannot be converted (alpha: ssh takes user@host or a host: letters, digits, dots, dashes, no space, quote or shell character). Correct it or remove it, then run init again.\n');
  assert.deepEqual(readdirSync(join(root, '.runline')), ['work.yaml']);
  writeFileSync(join(root, 'runline.hosts.json'), '[{');
  rmSync(join(root, '.runline'), { recursive: true });
  assert.match((await init(root)).err, /runline\.hosts\.json cannot be converted \(it is not JSON\)/);
});

test('it writes in the folder given by --root, and refuses what it does not know', async (t) => {
  const { copy, folder } = workplace(t);
  const root = copy('config/init-folder', 'atlas-app');
  const elsewhere = folder('elsewhere');
  assert.equal((await init(elsewhere, '--root', root)).code, 0);
  assert.deepEqual([existsSync(join(root, '.runline/work.yaml')), existsSync(join(elsewhere, '.runline'))], [true, false]);
  const odd = await init(root, '--force');
  assert.deepEqual([odd.code, odd.out], [2, '']);
  assert.match(odd.err, /--force/);
  assert.match((await init(root, '--help')).out, /never writes over a file/);
});

test('what init writes names nothing real: only the folder, this machine, and the invented examples', async (t) => {
  const root = workplace(t).folder('plain');
  await init(root);
  const written = text(root, 'work.yaml') + text(root, 'fleet.yaml');
  const all = (pattern) => [...new Set(written.match(pattern) ?? [])].sort();
  assert.deepEqual(all(/\b\d+\.\d+\.\d+\.\d+\b/g), ['10.0.0.11']);
  assert.deepEqual(all(/[\w.-]+@[\w.-]+/g), ['dev@10.0.0.11']);
  assert.deepEqual(all(/\b[\w-]+(?:\.[\w-]+)*\.(?:example|com|io|net|org|dev)\b/g), ['api.payments.example']);
  assert.deepEqual(all(/people: \[.*\]/g), ['people: [Ada, Linus]']);
  assert.deepEqual(all(/\/(?:srv|home|Users|opt)\/[\w./-]+/g), ['/srv/atlas']);
});
