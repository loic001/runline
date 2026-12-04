// `runline work init`: writes both files, every section commented, from what the folder holds.
// It never writes over a file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync, existsSync } from 'node:fs';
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
    const start = /^( *)# (?:people|folders|owners|numbered|agents|guard|release|coordinator|accounts):/.exec(line);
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
  for (const section of ['run', 'people', 'tests', 'owners', 'numbered', 'agents', 'guard', 'release']) assert.match(work, explained(section), `work.yaml explains ${section}`);
  for (const section of ['coordinator', 'accounts', 'machines']) assert.match(fleet, explained(section), `fleet.yaml explains ${section}`);
  for (const key of ['version', 'project', 'integration', 'full', 'folders', 'rules', 'timeLimit', 'attempts', 'command', 'removeEnv', 'blockHosts', 'protect', 'waits', 'stages', 'deploy', 'check', 'soak', 'approve', 'rollback']) assert.match(work, new RegExp(`\\b${key}:`), key);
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
Wrote .runline/fleet.yaml: this machine alone, box, the coordinator, 2 agents at once on the account main.
  Then runline work local runs the work here, with no ssh.
Then: runline work check
`);
  const work = readWork(text(root, 'work.yaml'));
  assert.deepEqual(work.problems.map((p) => [p.key, p.message]), [['tests.full', 'is empty: it takes a command on one line']]);
  const fleet = readFleet(text(root, 'fleet.yaml'));
  assert.deepEqual([fleet.problems, fleet.fleet.machines.map((m) => [m.name, m.local])], [[], [['box', true]]]);
  assert.equal(basename(root), 'My Shop 2');
});

test('7.2: with no older machines file, the fleet is this machine, the coordinator, 2 slots on one account, and check reads it ready', async (t) => {
  const root = workplace(t).copy('config/init-folder', 'atlas-app');
  rmSync(join(root, 'runline.hosts.json'));
  assert.equal((await init(root)).code, 0);
  const fleet = readFleet(text(root, 'fleet.yaml'));
  assert.deepEqual(fleet.problems, []);
  assert.deepEqual(plain(fleet.fleet.accounts), { main: { kind: 'subscription', monthlyCap: null } });
  assert.equal(fleet.fleet.coordinator, 'box');
  assert.deepEqual(fleet.fleet.machines.map((m) => [m.name, m.local, m.accounts, m.slots, m.work]), [['box', true, ['main'], 2, true]]);
  const checked = await run('check', root);
  assert.equal(checked.code, 0, checked.err + checked.out);
  assert.match(checked.out, /\.runline\/fleet\.yaml: read\. 1 machine; the coordinator is box\.\n/);
  assert.match(checked.out, /\n  box +2 slots, account main, this machine\n/);
  // the other sections stay examples in comments, valid once written for real
  const whole = readFleet(uncommented(text(root, 'fleet.yaml')));
  assert.deepEqual([whole.problems, Object.keys(whole.fleet.accounts)], [[], ['main']]);
});

test('a work file that declares agents of other runners gets a ready fleet with an account of each on this machine', async (t) => {
  const root = workplace(t).copy('config/init-folder', 'atlas-app');
  rmSync(join(root, 'runline.hosts.json'));
  mkdirSync(join(root, '.runline'), { recursive: true });
  writeFileSync(join(root, '.runline/work.yaml'), 'version: 1\nproject: atlas\nintegration: integ/main\nrun: []\ntests: { full: npm test }\nagents:\n  use:\n    careful: { runner: claude, model: opus }\n    quick: { runner: codex, model: gpt-5-codex }\n    gen: { runner: script, command: npm run gen }\n  default: careful\n');
  const got = await init(root);
  assert.equal(got.code, 0, got.err);
  assert.match(got.out, /^Wrote \.runline\/fleet\.yaml: this machine alone, box, the coordinator, 2 agents at once on the accounts main and codex \(runner codex\)\.$/m);
  const fleet = readFleet(text(root, 'fleet.yaml'));
  assert.deepEqual(fleet.problems, []);
  assert.deepEqual(plain(fleet.fleet.accounts), { main: { kind: 'subscription', monthlyCap: null }, codex: { kind: 'subscription', monthlyCap: null, runner: 'codex' } });
  assert.deepEqual(fleet.fleet.machines.map((m) => [m.name, m.accounts, m.slots]), [['box', ['main', 'codex'], 2]]);
  const checked = await run('check', root);
  assert.equal(checked.code, 0, checked.err + checked.out);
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

// Names that YAML reads as something else than the words they are.
const HOSTILE = ['n', 'y', 'on', 'no', 'yes', 'off', 'null', 'true', 'false', '42', '2026', '0015', '0', '1e5', '0x1f', '0b101', '0o17', '2026-12-02', '1-2', '007-bond', 'nan', 'inf', 'a-b', 'x'];

test('whatever the names found, what init writes is read back with the same values, and passes check', async (t) => {
  const { folder } = workplace(t);
  let rounds = 0;
  for (const name of [...HOSTILE, '@scope/yes', '@on/off', 'Null', 'YES', '~', '-n', '1.0', '.5', '[x]', '{a: 1}', '"quoted"', "it's", 'a # b', 'a: b', '*star', '&and', '!bang', '%pct', '@at', '`tick`', '? q', '- dash', 'tab\tname', '  spaced  ']) {
    const root = folder(`case-${rounds}`);
    rounds += 1;
    const changes = HOSTILE.filter((_, i) => (i + rounds) % 3 !== 0);
    for (const change of [...changes, 'Not A Change', 'under_score']) {
      mkdirSync(join(root, 'openspec/changes', change), { recursive: true });
      writeFileSync(join(root, 'openspec/changes', change, 'tasks.md'), '- [ ] 1.1 Do it\n');
    }
    const spaces = ['@scope/pkg', 'packages/yes', 'packages/0015', 'packages/null', 'on', '42', '1e5', 'apps/2026-12-02', 'n', '-dash', 'with space'];
    for (const space of spaces) {
      mkdirSync(join(root, space), { recursive: true });
      writeFileSync(join(root, space, 'package.json'), '{ "scripts": { "test": "node --test" } }');
    }
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name, workspaces: spaces, scripts: { test: 'node --test' } }));
    const machines = HOSTILE.filter((word) => /^[a-z][a-z0-9-]*$/.test(word)).slice(0, 12).map((word, i) => ({ name: word, ssh: ['10', '1e5', '0x1F', 'null', 'true', 'yes', '0b1', '2026-12-02', '1.5', '0015', 'dev@[fd7a:115c::1]', 'n'][i], root: ['/', '/srv/atlas', '/0015', '/null'][i % 4], runline: '/opt/runline.js', ...(i % 2 && { node: '/opt/node' }) }));
    writeFileSync(join(root, 'runline.hosts.json'), JSON.stringify(machines));

    const got = await init(root);
    assert.deepEqual([got.code, got.err], [0, ''], name);
    const work = readWork(text(root, 'work.yaml'));
    assert.deepEqual(work.problems, [], `${name}\n${text(root, 'work.yaml')}`);
    assert.match(work.work.project, /^[a-z][a-z0-9-]{0,23}$/);
    assert.ok(got.out.includes(`project ${work.work.project},`));
    assert.deepEqual(work.work.run.map((item) => item.change), [...changes].sort(), name);
    assert.deepEqual(plain(work.work.tests.folders), Object.fromEntries(spaces.filter((space) => !/^-| /.test(space)).map((space) => [space, `npm test -w ${space}`])), name);
    const fleet = readFleet(text(root, 'fleet.yaml'));
    assert.deepEqual(fleet.problems, [], `${name}\n${text(root, 'fleet.yaml')}`);
    assert.deepEqual(fleet.fleet.machines.map((m) => ({ name: m.name, ssh: m.ssh, root: m.root, runline: m.runline, ...(m.node !== 'node' && { node: m.node }) })), machines, name);
    assert.equal((await run('check', root)).code, 0, `${name}: check accepts what init wrote`);
  }
  assert.ok(rounds > 40);
  // the name of the folder, when there is no package.json
  for (const name of ['yes', 'null', '42', 'on', 'n']) {
    const root = folder(`named/${name}`);
    await init(root);
    assert.match(readWork(text(root, 'work.yaml')).problems.map((p) => p.key).join(), /^tests\.full$/, `${name}: all but the test command is read`);
    assert.deepEqual(readFleet(text(root, 'fleet.yaml')).problems, []);
  }
});

test('a word is written plainly only when it is read back as itself', async () => {
  const { yamlWord, parseYaml } = await import('../../src/work/core/index.js');
  assert.deepEqual(['atlas', 'npm test', 'integ/main', '/srv/atlas', 'dev@10.0.0.11', 'packages/db'].map((word) => yamlWord(word)), ['atlas', 'npm test', 'integ/main', '/srv/atlas', 'dev@10.0.0.11', 'packages/db']);
  assert.deepEqual(['yes', '42', 'null', '@scope/pkg', '0015', 'a # b', '', ' a', 'a: b', '2026-12-02'].map((word) => yamlWord(word)), ['"yes"', '"42"', '"null"', '"@scope/pkg"', '"0015"', '"a # b"', '""', '" a"', '"a: b"', '"2026-12-02"']);
  for (const word of [...HOSTILE, 'a"b\\c', "it's", 'x\ty', 'é—ü', '[a]', '{a}', 'a, b', '- a', '? a', '#a', '<<', 'true', '~', 'a:', ':a', '"', "'"]) {
    const asValue = parseYaml(`k: ${yamlWord(word)}\n`);
    assert.deepEqual([asValue.problems, asValue.root.entries[0].value.value], [[], word], word);
    const asKey = parseYaml(`${yamlWord(word, { key: true })}: 1\n`);
    assert.deepEqual([asKey.problems, asKey.root.entries[0].key], [[], word], `${word} as a key`);
    const inList = parseYaml(`  - ${yamlWord(word)}\n`);
    assert.deepEqual([inList.problems, inList.root.items[0].value], [[], word], `${word} in a list`);
  }
});

test('the fleet file says in its first line that it holds addresses', async (t) => {
  const root = workplace(t).folder('plain');
  await init(root);
  assert.equal(text(root, 'fleet.yaml').split('\n')[0], '# This file holds the addresses of your machines: keep it out of a repository that others read.');
});

test('init writes nowhere but in a folder .runline of a folder that is there', async (t) => {
  const { copy, folder, top } = workplace(t);
  // --root that does not exist: refused, nothing created
  const missing = join(top, 'not/there');
  const none = await init(top, '--root', missing);
  assert.deepEqual([none.code, none.out], [2, '']);
  assert.equal(none.err, '--root is not a folder that exists: nothing was created.\nTry runline work init --help\n');
  assert.equal(existsSync(join(top, 'not')), false);
  // .runline is a link: not written through
  const linked = copy('config/init-folder', 'linked');
  const outside = folder('outside');
  symlinkSync(outside, join(linked, '.runline'));
  const through = await init(linked);
  assert.deepEqual([through.code, through.out], [1, '']);
  assert.equal(through.err, '.runline is a link: init does not write through a link. Nothing was written.\n');
  assert.deepEqual(readdirSync(outside), []);
  // .runline is a file
  const filed = copy('config/init-folder', 'filed');
  writeFileSync(join(filed, '.runline'), 'mine\n');
  const file = await init(filed);
  assert.deepEqual([file.code, file.out], [1, '']);
  assert.equal(file.err, '.runline is a file, and init writes its two files in a folder of that name: move it away. Nothing was written.\n');
  assert.equal(readFileSync(join(filed, '.runline'), 'utf8'), 'mine\n');
  // an old machines file of the wrong shape: a plain sentence
  for (const [old, why] of [['{"machines":5}', 'it must be a list of machines'], ['null', 'it must be a list of machines'], ['7', 'it must be a list of machines'], ['[5]', 'machine 1 is not an object'], ['[]', 'it lists no machine'], ['{"machines":{"alpha":{}}}', 'it must be a list of machines']]) {
    const shaped = copy('config/init-folder', `shaped-${old.length}-${why.length}`);
    writeFileSync(join(shaped, 'runline.hosts.json'), old);
    const got = await init(shaped);
    assert.equal(got.code, 1, old);
    assert.match(got.err, new RegExp(`^\\.runline/fleet\\.yaml is not written: runline\\.hosts\\.json cannot be converted \\(${why}`), old);
    assert.doesNotMatch(got.err, /TypeError|is not a function|\n\s+at /, old);
    assert.deepEqual(readdirSync(join(shaped, '.runline')), ['work.yaml']);
  }
});

test('workspaces: one key each, and what the reader would refuse is left out and said', async (t) => {
  const { folder } = workplace(t);
  const root = folder('spaces');
  const long = `packages/${'l'.repeat(125)}`;
  const kept = ['packages/a', 'packages/b', 'packages/on', 'packages/1.10', 'apps/2026-01-01', '012', 'null', '1.10', 'on', 'packages/-opt'.replace('-', 'x-'), 'q7Zp2Lm9Xw4Tn8Rb3Kd6Vf1Hs5Jc0Gy2Ua7Ee'.slice(0, 20)];
  const refusedByTheReader = ['constructor', '__proto__', 'prototype', long, 'packages/-rf', 'q7Zp2Lm9Xw4Tn8Rb3Kd6Vf1Hs5Jc0Gy2Ua7Ee', 'with space'];
  for (const space of [...kept, ...refusedByTheReader]) {
    mkdirSync(join(root, space), { recursive: true });
    writeFileSync(join(root, space, 'package.json'), '{ "scripts": { "test": "node --test" } }');
  }
  // every folder twice or more: by a star, by its name, by another way to write it
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'atlas', scripts: { test: 'node --test' }, workspaces: ['packages/*', 'packages/a', './packages/a/', 'packages/b', 'apps/*', ...kept, ...refusedByTheReader, 'packages/*'] }));
  const got = await init(root);
  assert.deepEqual([got.code, got.err], [0, '']);
  const yaml = text(root, 'work.yaml');
  const work = readWork(yaml);
  assert.deepEqual(work.problems, [], yaml);
  assert.deepEqual(Object.keys(work.work.tests.folders).sort(), [...new Set(kept)].sort());
  assert.ok(yaml.split('\n').every((line) => line.length <= 1024));
  assert.match(got.out, /  7 workspaces are left out: the reader would refuse them as keys of tests\.folders \(packages\/-rf, constructor, __proto__, prototype, and 3 that are not plain names\)\.\n/);
  assert.equal((await run('check', root)).code, 0);
});

test('a machine of the old file that the reader would refuse is left out and said; with none left, fleet.yaml is not written', async (t) => {
  const { folder } = workplace(t);
  const root = folder('machines');
  const one = (name) => ({ name, ssh: 'dev@10.0.0.11', root: '/srv/atlas', runline: '/opt/runline.js' });
  writeFileSync(join(root, 'runline.hosts.json'), JSON.stringify([one('alpha'), one('constructor'), one('prototype'), one('on'), one('null')]));
  const got = await init(root);
  assert.equal(got.code, 0);
  assert.deepEqual(readFleet(text(root, 'fleet.yaml')).fleet.machines.map((m) => m.name), ['alpha', 'on', 'null']);
  assert.match(got.out, /  2 machines are left out: the reader would refuse their names \(constructor, prototype\)\.\n/);
  const none = folder('none');
  writeFileSync(join(none, 'runline.hosts.json'), JSON.stringify([one('constructor')]));
  const refused = await init(none);
  assert.equal(refused.code, 1);
  assert.match(refused.err, /fleet\.yaml is not written: runline\.hosts\.json cannot be converted \(none of its machines has a name the reader takes\)/);
});

test('init reads regular files only, and never a whole tasks.md', async (t) => {
  const { folder } = workplace(t);
  const root = folder('pipes');
  for (const change of ['billing', 'search', 'piped']) mkdirSync(join(root, 'openspec/changes', change), { recursive: true });
  writeFileSync(join(root, 'openspec/changes/billing/tasks.md'), '- [ ] 1.1 Do it\n');
  // 300 KB of tasks: it is there, and that is all init asks
  writeFileSync(join(root, 'openspec/changes/search/tasks.md'), '- [ ] 1.1 Do it\n'.repeat(20_000));
  execFileSync('mkfifo', [join(root, 'openspec/changes/piped/tasks.md')]);
  execFileSync('mkfifo', [join(root, 'runline.hosts.json')]);
  execFileSync('mkfifo', [join(root, 'package.json')]);
  const got = await Promise.race([init(root), new Promise((_, reject) => setTimeout(() => reject(new Error('init hangs on a pipe')), 4000).unref())]);
  assert.equal(got.code, 1);
  assert.deepEqual(readWork(text(root, 'work.yaml')).problems.map((p) => p.key), ['tests.full'], 'package.json is a pipe: no test command is found');
  assert.match(text(root, 'work.yaml'), /run:\n {2}- billing\n {2}- search\n\n/);
  assert.equal(got.err, '.runline/fleet.yaml is not written: runline.hosts.json cannot be converted (it is not a regular file). Correct it or remove it, then run init again.\n');
  const source = readFileSync(join(import.meta.dirname, '../../src/work/init.js'), 'utf8');
  assert.doesNotMatch(source, /\breadFile\b/, 'init reads through readCapped only');
});

test('a folder that cannot be written, and a package name that is no words, are said in a sentence', async (t) => {
  const { folder, copy } = workplace(t);
  const locked = copy('config/init-folder', 'locked');
  chmodSync(locked, 0o555);
  const got = await init(locked).finally(() => chmodSync(locked, 0o755));
  assert.deepEqual([got.code, got.out], [1, '']);
  assert.equal(got.err, '.runline cannot be created in this folder (EACCES): nothing was written.\n');
  for (const name of [5, null, { a: 1 }, ['x'], true, '']) {
    const root = folder(`named-${JSON.stringify(name).replace(/\W/g, '')}x`);
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name, scripts: { test: 'node --test' }, workspaces: 7 }));
    const named = await init(root);
    assert.equal(named.code, 0);
    assert.match(named.out, /  The name in package\.json is not a word: the name of the folder is taken\.\n/);
    assert.match(readWork(text(root, 'work.yaml')).work.project, /^named-/);
  }
  const odd = folder('odd');
  writeFileSync(join(odd, 'package.json'), JSON.stringify({ name: 'atlas', scripts: 'npm test', workspaces: { packages: 'all' } }));
  assert.equal((await init(odd)).code, 0);
});

test('what init prints carries no control character, whatever the folder and its changes are named', async (t) => {
  const { top } = workplace(t);
  const root = join(top, 'in\x1b[2Jside\u202e');
  mkdirSync(join(root, 'openspec/changes/bad\x07name'), { recursive: true });
  writeFileSync(join(root, 'openspec/changes/bad\x07name/tasks.md'), '- [ ] 1.1 Do it\n');
  mkdirSync(join(root, 'packages/a\x1bb'), { recursive: true });
  writeFileSync(join(root, 'packages/a\x1bb/package.json'), '{ "scripts": { "test": "node --test" } }');
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'at\x1blas', scripts: { test: 'node --test' }, workspaces: ['packages/*'] }));
  const got = await init(root);
  assert.equal(got.code, 0);
  assert.doesNotMatch(got.out + got.err + text(root, 'work.yaml') + text(root, 'fleet.yaml'), /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202e]/);
  const missing = await init(top, '--root', join(top, 'no\x1bthere'));
  assert.doesNotMatch(missing.err, /\x1b/);
});
