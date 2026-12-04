// .runline/fleet.yaml: where work may run. It replaces runline.hosts.json, which is still read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FLEET_FILE, HOSTS_FILE, OLD_FORMAT, loadHosts, readFleet, readHosts } from '../src/hosts/config.js';
import { accountsOf } from '../src/work/core/runners.js';
import { sshCommand } from '../src/hosts/ssh.js';
import { createFleet } from '../src/hosts/fleet.js';
import { formatProblem } from '../src/work/core/index.js';
import { CLASSES, SECRET_PARTS, assertMarked, fixtures, plain } from './work/fixtures.js';

const ALL = fixtures('fleet');
const fixture = (name) => ALL.find((f) => f.name === `${name}.yaml`);
const read = (name) => plain(readFleet(fixture(name).text));
const OLD = [{ name: 'laptop', local: true }, { name: 'alpha', ssh: 'dev@10.0.0.11', root: '/srv/atlas', runline: '/opt/runline/bin/runline.js' }];

test('the release machine is the coordinator unless the file names another machine of it', () => {
  assert.deepEqual([read('ok-release').fleet.coordinator, read('ok-release').fleet.release], ['alpha', 'beta']);
  assert.equal(read('ok-smallest').fleet.release, null, 'no coordinator, no release machine');
  assert.equal(read('only-release-unknown').fleet, null);
});

test('owner: the person who repairs a broken stage of a project with no people, written as a name of people', () => {
  const text = (owner) => `version: 1\ncoordinator: alpha\nowner: ${owner}\naccounts: { main: subscription }\nmachines:\n  alpha: { local: true, account: main, slots: 1 }\n`;
  assert.equal(readFleet(text('ada')).fleet.owner, 'ada');
  assert.equal(readFleet('version: 1\nmachines:\n  alpha: { local: true }\n').fleet.owner, null);
  assert.deepEqual(readFleet(text('[ada, sam]')).problems.map((p) => p.key), ['owner']);
});

test('the fleet of the design is read: coordinator, accounts as labels, machines', () => {
  const { fleet, defaults, problems } = read('ok-whole');
  assert.deepEqual(problems, []);
  assert.deepEqual(fleet, {
    version: 1,
    coordinator: 'alpha',
    release: 'alpha',
    owner: null,
    accounts: { main: { kind: 'subscription', monthlyCap: null }, spare: { kind: 'api-key', monthlyCap: { amount: 400, currency: 'USD', written: '400 USD' } } },
    machines: [
      {
        name: 'alpha', local: false, ssh: 'dev@10.0.0.11', root: '/srv/atlas', runline: null, node: 'node', accounts: ['main'], slots: 16, work: true,
        limits: { load: 28, freeMemory: { megabytes: 16384, written: '16GB' }, freeDisk: { percent: 20, written: '20%' } }, only: [],
      },
      { name: 'laptop', local: true, ssh: null, root: null, runline: null, node: null, accounts: ['main'], slots: 3, work: true, limits: { load: null, freeMemory: null, freeDisk: null }, only: ['on-power', 'awake'] },
      { name: 'viewer', local: false, ssh: 'dev@10.0.0.12', root: '/srv/atlas', runline: null, node: 'node', accounts: [], slots: null, work: false, limits: { load: null, freeMemory: null, freeDisk: null }, only: [] },
    ],
  });
  assert.deepEqual(defaults.map((d) => d.key), ['machines.alpha.runline', 'machines.alpha.only', 'machines.laptop.limits', 'machines.viewer.runline', 'machines.viewer.slots']);
});

test('a machine without slots is shown and never given work', () => {
  const { fleet, defaults } = read('ok-whole');
  assert.deepEqual(fleet.machines.map((m) => [m.name, m.work]), [['alpha', true], ['laptop', true], ['viewer', false]]);
  assert.deepEqual(defaults.find((d) => d.key === 'machines.viewer.slots'), { key: 'machines.viewer.slots', value: 'none: shown on the page, never given work' });
  // ... and it is on the page, as every other machine
  const dir = mkdtempSync(join(tmpdir(), 'runline-fleet-'));
  mkdirSync(join(dir, '.runline'));
  writeFileSync(join(dir, FLEET_FILE), fixture('ok-whole').text);
  return loadHosts({ root: dir, hostname: 'box' }).then((loaded) => {
    assert.deepEqual(loaded.hosts.map((h) => h.name), ['alpha', 'laptop', 'viewer']);
    const shown = createFleet({ ...loaded, root: dir, read: async () => ({ metrics: null }), ask: async () => ({}) });
    assert.deepEqual(shown.remotes().map((m) => m.name), ['alpha', 'viewer']);
  });
});

test('slots written 0 give no work either; the smallest fleet is one local machine', () => {
  const blocks = read('ok-blocks');
  assert.deepEqual(blocks.problems, []);
  assert.deepEqual(blocks.fleet.machines.map((m) => [m.name, m.slots, m.work, m.limits.load, m.only]), [['alpha', 0, false, 27.5, []], ['laptop', 256, true, null, ['awake']]]);
  assert.deepEqual(blocks.fleet.accounts, { main: { kind: 'subscription', monthlyCap: null }, spare: { kind: 'api-key', monthlyCap: null }, third: { kind: 'api-key', monthlyCap: null } });
  const small = read('ok-smallest');
  assert.deepEqual([small.problems, small.fleet.coordinator, small.fleet.accounts], [[], null, {}]);
  assert.deepEqual(small.defaults.map((d) => d.key), ['coordinator', 'accounts', 'machines.laptop.slots']);
  assert.equal(small.defaults[0].value, 'none: no work is placed until a machine is named coordinator');
});

test('a project named in the fleet file is refused: one fleet serves many projects', () => {
  const { fleet, problems } = read('no-project-here');
  assert.equal(fleet, null);
  assert.deepEqual(problems.map((p) => [p.line, p.key]), [[2, 'project'], [3, 'run'], [8, 'machines.alpha.project'], [9, 'machines.alpha.projects']]);
  for (const p of problems) assert.equal(p.message, 'a project is named in its own .runline/work.yaml: the fleet file names none, so one fleet serves many projects');
});

test('what ends in a shell command on another machine is as safe as in runline.hosts.json', () => {
  const machine = (fields) => `version: 1\nmachines:\n  alpha: ${JSON.stringify({ ssh: 'dev@10.0.0.11', root: '/srv/atlas', runline: '/opt/runline/bin/runline.js', ...fields })}\n`;
  assert.deepEqual(readFleet(machine({})).problems, []);
  const refused = [
    ['ssh', '-oProxyCommand=touch /tmp/x'], ['ssh', 'dev@host; reboot'], ['ssh', 'dev@host name'], ['ssh', 'dev@$(id)'], ['ssh', "dev@'host'"], ['ssh', 'u@-host'], ['ssh', 'dev@host`id`'], ['ssh', 'a|b'], ['ssh', 'a&b'], ['ssh', 'a\nb'],
    ['root', 'srv/atlas'], ['root', '/srv/my atlas'], ['root', '/srv/atlas;reboot'], ['root', '/srv/`id`'], ['root', '/srv/$HOME'], ['root', '/srv/"x"'], ['root', '/srv/x|y'], ['root', '/srv/../etc'], ['root', '~/atlas'], ['root', '/srv/x\ny'],
    ['runline', 'runline'], ['runline', '/x/runline.js --hosts /tmp/x'], ['runline', '/x/../runline.js'], ['runline', '/x/$(id).js'],
    ['node', 'node --eval x'], ['node', 'nodejs'], ['node', '/opt/node;id'], ['node', '/opt/../node'],
  ];
  for (const [field, value] of refused) {
    const text = machine({ [field]: value });
    // the same value, in the old file, is refused too
    assert.throws(() => readHosts([{ name: 'laptop', local: true }, { name: 'alpha', ssh: 'dev@10.0.0.11', root: '/srv/atlas', runline: '/opt/runline/bin/runline.js', [field]: value }], 'x'), new RegExp(field), `${field} ${JSON.stringify(value)} in the old file`);
    const { fleet, problems } = readFleet(text);
    assert.equal(fleet, null, `${field} ${JSON.stringify(value)}`);
    assert.deepEqual(problems.map((p) => p.key), [`machines.alpha.${field}`], `${field} ${JSON.stringify(value)}`);
    // (`runline` alone is also the name of the key)
    if (value !== 'runline') assert.ok(!problems.map(formatProblem).join('').includes(value), `the value ${JSON.stringify(value)} is not printed`);
  }
  for (const [field, value] of [['ssh', 'alpha'], ['ssh', 'dev@[fd7a:115c::1]'], ['node', '/opt/node/v24.1.0/bin/node'], ['root', '/srv/atlas.d/app-2']]) {
    assert.deepEqual(readFleet(machine({ [field]: value })).problems, [], `${field} ${value}`);
  }
});

test('every problem of the file is given at once, with file, line, key and nearest key; a secret is not printed', () => {
  const { problems } = read('no-many-at-once');
  assert.deepEqual(problems.map((p) => [p.file, p.line, p.key]), [[FLEET_FILE, 2, 'project'], [FLEET_FILE, 4, 'accounts.spare.monthlyCap'], [FLEET_FILE, 7, 'machines.alpha.ssh'], [FLEET_FILE, 9, 'machines.alpha.slot'], [FLEET_FILE, 10, 'machines.alpha.account']]);
  assert.equal(problems[3].nearest, 'slots');
  assert.equal(problems[1].message, 'takes an amount with its currency, as 400 USD: a number alone has no unit (USD, what the usage is counted in)');
  for (const name of ['no-many-at-once', 'no-secret-value']) {
    const said = JSON.stringify(read(name)) + read(name).problems.map(formatProblem).join('\n');
    for (const part of SECRET_PARTS) assert.ok(!said.includes(part), `${name} prints ${part}`);
  }
});

test('every fixture: the problems are the marked ones, with their lines, keys and words', () => {
  assert.deepEqual([...new Set(ALL.map((f) => f.kind))].sort(), [...CLASSES].sort());
  assert.ok(ALL.length >= 25);
  for (const f of ALL) {
    const got = readFleet(f.text);
    if (f.kind === 'ok') {
      assert.deepEqual([got.problems, f.expected], [[], []], f.name);
      assert.ok(got.fleet, f.name);
    } else {
      assert.equal(got.fleet, null, f.name);
      assert.ok(f.expected.length, `${f.name} marks what it expects`);
      assertMarked(assert, f, got.problems);
    }
  }
});

test('the page reads the machines of fleet.yaml as it read those of runline.hosts.json', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'runline-fleet-'));
  mkdirSync(join(dir, '.runline'));
  writeFileSync(join(dir, FLEET_FILE), fixture('ok-shown-only').text);
  const loaded = await loadHosts({ root: dir, hostname: 'Box.local' });
  assert.equal(loaded.file, join(dir, FLEET_FILE));
  assert.equal(loaded.old, undefined);
  assert.deepEqual(loaded.fleet.machines.map((m) => m.name), ['alpha', 'beta']);
  // no machine is local in the file: this one is added, as before
  assert.deepEqual(loaded.hosts, [
    { name: 'box', local: true },
    { name: 'alpha', local: false, ssh: 'alpha', root: '/srv/atlas', runline: '/opt/runline/bin/runline.js', node: '/opt/node/bin/node', every: 15 },
    { name: 'beta', local: false, ssh: 'dev@[fd7a:115c::1]', root: '/srv/atlas', runline: '/opt/runline/bin/runline.js', node: 'node', every: 15 },
  ]);
  assert.deepEqual(sshCommand(loaded.hosts[1])[1].slice(-7), ['alpha', '/opt/node/bin/node', '/opt/runline/bin/runline.js', '--json', '--metrics', '--root', '/srv/atlas']);
});

test('a machine without a path to runline is asked with the runline command of that machine', () => {
  const { fleet } = read('ok-whole');
  assert.equal(fleet.machines[0].runline, null);
  assert.deepEqual(sshCommand({ name: 'alpha', local: false, ssh: 'dev@10.0.0.11', root: '/srv/atlas', node: 'node', every: 15 }), ['ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', '--', 'dev@10.0.0.11', 'runline', '--json', '--metrics', '--root', '/srv/atlas']]);
  // with a path, as before
  assert.deepEqual(sshCommand({ ssh: 'dev@10.0.0.11', root: '/srv/atlas', runline: '/opt/runline.js' })[1].slice(5), ['dev@10.0.0.11', 'node', '/opt/runline.js', '--json', '--metrics', '--root', '/srv/atlas']);
});

test('a refused or empty fleet.yaml does not stop the board: this machine alone, every problem said, the old file never read in its place', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'runline-fleet-'));
  mkdirSync(join(dir, '.runline'));
  writeFileSync(join(dir, FLEET_FILE), fixture('no-many-at-once').text);
  writeFileSync(join(dir, HOSTS_FILE), JSON.stringify(OLD));
  const refused = await loadHosts({ root: dir, hostname: 'box' });
  assert.deepEqual(refused.hosts, [{ name: 'box', local: true }], 'not the machines of the old file');
  assert.deepEqual([refused.file, refused.fleet, refused.old], [join(dir, FLEET_FILE), undefined, undefined]);
  const lines = refused.problems.split('\n');
  assert.equal(lines.length, 8, 'the file, its five problems, a blank line, what stops');
  assert.match(lines[0], /fleet\.yaml is refused, 5 problems:$/);
  assert.equal(lines[4], `${join(dir, FLEET_FILE)}:9  machines.alpha.slot: runline does not know this key, did you mean slots?`);
  assert.equal(lines[7], 'The page shows this machine alone. No work is placed, and `runline work` stops, until the file is read. runline.hosts.json beside it is not read in its place.');
  assert.ok(!SECRET_PARTS.some((part) => refused.problems.includes(part)));
  // empty, or not a file that can be read: the same
  writeFileSync(join(dir, FLEET_FILE), '');
  const empty = await loadHosts({ root: dir, hostname: 'box' });
  assert.deepEqual(empty.hosts, [{ name: 'box', local: true }]);
  assert.match(empty.problems, /fleet\.yaml is refused, 1 problem:\n.*fleet\.yaml:1 {2}the file is empty/);
  writeFileSync(join(dir, FLEET_FILE), `version: 1\n${'# x\n'.repeat(70_000)}machines: { laptop: { local: true } }\n`);
  const long = await loadHosts({ root: dir, hostname: 'box' });
  assert.deepEqual(long.hosts, [{ name: 'box', local: true }]);
  assert.match(long.problems, /fleet\.yaml is longer than 256 KB: it is not read\n/);
  // a good one wins over the old file
  writeFileSync(join(dir, FLEET_FILE), fixture('ok-smallest').text);
  const good = await loadHosts({ root: dir, hostname: 'box' });
  assert.deepEqual([good.hosts, good.problems], [[{ name: 'laptop', local: true }], undefined]);
});

test('machines named as this one and `here`: said in words, in both files', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'runline-fleet-'));
  mkdirSync(join(dir, '.runline'));
  writeFileSync(join(dir, FLEET_FILE), 'version: 1\nmachines:\n  box: { ssh: a, root: /srv }\n  here: { ssh: b, root: /srv }\n');
  const got = await loadHosts({ root: dir, hostname: 'box' });
  assert.deepEqual(got.hosts, [{ name: 'box', local: true }]);
  assert.match(got.problems, /machines are named box, as this machine, and here: no name is left for this machine\. Write local: true on the one that is this machine, or rename one\./);
  assert.equal((await loadHosts({ root: dir, hostname: 'other' })).hosts.length, 3);
  const old = [{ name: 'box', ssh: 'a', root: '/srv', runline: '/r.js' }, { name: 'here', ssh: 'b', root: '/srv', runline: '/r.js' }];
  assert.throws(() => readHosts(old, 'box'), /machines are named box, as this machine, and here: no name is left for this machine/);
  assert.deepEqual(readHosts(old, 'other').map((h) => h.name), ['other', 'box', 'here']);
  assert.deepEqual(readHosts([old[0]], 'box').map((h) => h.name), ['here', 'box'], 'as before');
});

test('runline.hosts.json alone is read exactly as before, and said to be the old format', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'runline-fleet-'));
  writeFileSync(join(dir, HOSTS_FILE), JSON.stringify(OLD));
  const loaded = await loadHosts({ root: dir, hostname: 'box' });
  assert.deepEqual(loaded.hosts, readHosts(OLD, 'box'));
  assert.deepEqual(loaded.hosts[1], { name: 'alpha', local: false, ssh: 'dev@10.0.0.11', root: '/srv/atlas', runline: '/opt/runline/bin/runline.js', node: 'node', every: 15 });
  assert.equal(loaded.file, join(dir, HOSTS_FILE));
  assert.equal(loaded.fleet, undefined, 'no work is placed from the old file');
  assert.equal(loaded.old, OLD_FORMAT);
  assert.match(OLD_FORMAT, /runline\.hosts\.json is the old format/);
  assert.match(OLD_FORMAT, /no work is placed from it/);
  assert.match(OLD_FORMAT, /runline work init/);
  // given by --hosts: the file given is named, and init, which converts another file, is not proposed
  writeFileSync(join(dir, 'other.json'), JSON.stringify(OLD));
  const given = await loadHosts({ root: dir, file: join(dir, 'other.json'), hostname: 'box' });
  assert.equal(given.old, `${join(dir, 'other.json')} is in the old format of the machines file: it is still read, and no work is placed from it.`);
  assert.doesNotMatch(given.old, /runline\.hosts\.json|init/);
  writeFileSync(join(dir, 'long.json'), `[${' '.repeat(300_000)}]`);
  await assert.rejects(loadHosts({ root: dir, file: join(dir, 'long.json'), hostname: 'box' }), /long\.json is longer than 256 KB/);
  // no file at all: this machine alone, and nothing is old
  assert.deepEqual(await loadHosts({ root: mkdtempSync(join(tmpdir(), 'runline-fleet-')), hostname: 'box' }), { hosts: [{ name: 'box', local: true }], file: null });
});

// The board, started for real in a folder: what the terminal says of its machines file.
async function board(t, files, args = []) {
  const { spawn } = await import('node:child_process');
  const { workplace } = await import('./places.js');
  const { folder, home } = workplace(t);
  const root = folder('work');
  mkdirSync(join(root, '.runline'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, name), text);
  const child = spawn(process.execPath, [join(import.meta.dirname, '../bin/runline.js'), '--no-open', '--port', '0', ...args], { cwd: root, env: { PATH: process.env.PATH, HOME: home, USERPROFILE: home }, stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => child.kill('SIGKILL'));
  let out = '';
  let err = '';
  child.stdout.on('data', (part) => { out += part; });
  child.stderr.on('data', (part) => { err += part; });
  const ended = new Promise((resolve) => child.on('close', resolve));
  // it either prints its address, or ends
  await Promise.race([ended, new Promise((resolve) => child.stdout.on('data', () => /token=/.test(out) && resolve()))]);
  const started = /token=/.test(out);
  child.kill('SIGTERM');
  return { started, err, code: await ended };
}

test('the board starts on runline.hosts.json as before, and the terminal says it is the old format', async (t) => {
  const got = await board(t, { [HOSTS_FILE]: '[{ "name": "laptop", "local": true }]' });
  assert.equal(got.started, true, got.err);
  assert.equal(got.err, `${OLD_FORMAT}\n`);
});

test('the board starts on .runline/fleet.yaml and says nothing; on a refused one it starts too, with this machine alone and the problems said', async (t) => {
  const good = await board(t, { [FLEET_FILE]: fixture('ok-smallest').text });
  assert.deepEqual([good.started, good.err], [true, '']);
  const bad = await board(t, { [FLEET_FILE]: fixture('no-key-misspelled-machine').text, [HOSTS_FILE]: '[{ "name": "laptop", "local": true }]' });
  assert.equal(bad.started, true, 'a refused fleet does not stop the board');
  assert.match(bad.err, /fleet\.yaml is refused, 1 problem:\n.*fleet\.yaml:5 {2}machines\.laptop\.slot: runline does not know this key, did you mean slots\?\n\nThe page shows this machine alone\. No work is placed, and `runline work` stops, until the file is read\. runline\.hosts\.json beside it is not read in its place\.\n$/);
  const other = await board(t, { 'other.json': '[{ "name": "laptop", "local": true }]' }, ['--hosts', 'other.json']);
  assert.equal(other.started, true);
  assert.equal(other.err, 'other.json is in the old format of the machines file: it is still read, and no work is placed from it.\n');
});

const within = (ms, promise, what) => Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error(`${what}: no answer after ${ms} ms`)), ms).unref())]);

test('only a regular file is read as a config file: a pipe, a folder or bytes that are no text never hang or pass', async () => {
  const { execFileSync } = await import('node:child_process');
  const { readCapped } = await import('../src/hosts/read.js');
  const dir = mkdtempSync(join(tmpdir(), 'runline-fleet-'));
  mkdirSync(join(dir, '.runline'));
  execFileSync('mkfifo', [join(dir, FLEET_FILE)]);
  const piped = await within(3000, loadHosts({ root: dir, hostname: 'box' }), 'a pipe named fleet.yaml');
  assert.deepEqual(piped.hosts, [{ name: 'box', local: true }]);
  assert.match(piped.problems, /fleet\.yaml is not a regular file: it is not read\n/);
  await assert.rejects(within(3000, readCapped(join(dir, FLEET_FILE)), 'readCapped'), { code: 'NOT_A_FILE' });

  const old = mkdtempSync(join(tmpdir(), 'runline-fleet-'));
  execFileSync('mkfifo', [join(old, HOSTS_FILE)]);
  await assert.rejects(within(3000, loadHosts({ root: old, hostname: 'box' }), 'a pipe named runline.hosts.json'), /runline\.hosts\.json is not a regular file: it is not read/);
  await assert.rejects(within(3000, loadHosts({ root: tmpdir(), file: join(old, HOSTS_FILE), hostname: 'box' }), '--hosts a pipe'), /is not a regular file/);

  const folder = mkdtempSync(join(tmpdir(), 'runline-fleet-'));
  mkdirSync(join(folder, FLEET_FILE), { recursive: true });
  assert.match((await loadHosts({ root: folder, hostname: 'box' })).problems, /is not a regular file/);

  // a link to a regular file is read, as before; a link to a pipe is not
  const linked = mkdtempSync(join(tmpdir(), 'runline-fleet-'));
  mkdirSync(join(linked, '.runline'));
  writeFileSync(join(linked, 'real.yaml'), fixture('ok-smallest').text);
  const { symlinkSync, rmSync } = await import('node:fs');
  symlinkSync(join(linked, 'real.yaml'), join(linked, FLEET_FILE));
  assert.deepEqual((await loadHosts({ root: linked, hostname: 'box' })).hosts, [{ name: 'laptop', local: true }]);
  rmSync(join(linked, FLEET_FILE));
  symlinkSync(join(dir, FLEET_FILE), join(linked, FLEET_FILE));
  assert.match((await within(3000, loadHosts({ root: linked, hostname: 'box' }), 'a link to a pipe')).problems, /is not a regular file/);

  // bytes that are not UTF-8
  const bytes = mkdtempSync(join(tmpdir(), 'runline-fleet-'));
  mkdirSync(join(bytes, '.runline'));
  writeFileSync(join(bytes, FLEET_FILE), Buffer.concat([Buffer.from('version: 1\nmachines: { laptop: { local: true } } # '), Buffer.from([0xff, 0xfe, 0xc3, 0x28]), Buffer.from('\n')]));
  assert.match((await loadHosts({ root: bytes, hostname: 'box' })).problems, /fleet\.yaml is not valid UTF-8: it is not read\n/);
  writeFileSync(join(bytes, HOSTS_FILE), Buffer.from([0x5b, 0xff, 0x5d]));
  await assert.rejects(loadHosts({ root: tmpdir(), file: join(bytes, HOSTS_FILE), hostname: 'box' }), /is not valid UTF-8: it is not read/);
});

test('no path printed for the machines files carries a control character or one that is not seen', async () => {
  const top = mkdtempSync(join(tmpdir(), 'runline-fleet-'));
  const dir = join(top, 'odd\x1b[2J\x07\u202edir');
  mkdirSync(join(dir, '.runline'), { recursive: true });
  const clean = (text) => assert.doesNotMatch(text, /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202e]/);
  writeFileSync(join(dir, FLEET_FILE), fixture('no-key-misspelled-machine').text);
  const refused = await loadHosts({ root: dir, hostname: 'box' });
  clean(refused.problems);
  assert.match(refused.problems, /odd\?\[2J\?\?dir\/\.runline\/fleet\.yaml:5 {2}machines\.laptop\.slot/);
  writeFileSync(join(dir, 'other.json'), JSON.stringify(OLD));
  clean((await loadHosts({ root: dir, file: join(dir, 'other.json'), hostname: 'box' })).old);
  for (const [name, text] of [['bad.json', '[{'], ['odd.json', '[{ "name": "a b" }]'], ['none.json', null]]) {
    if (text !== null) writeFileSync(join(dir, name), text);
    await assert.rejects(loadHosts({ root: dir, file: join(dir, name), hostname: 'box' }), (error) => {
      clean(error.message);
      return true;
    });
  }
});

// ---------------------------------------------------------------- accounts per runner (runline-runners 1.2)

test('1.2: an account names its runner, Claude by default, and a machine holds one account per runner', () => {
  const { fleet, problems } = read('ok-runners');
  assert.deepEqual(problems, []);
  assert.deepEqual(fleet.accounts, { main: { kind: 'subscription', monthlyCap: null }, team: { kind: 'subscription', monthlyCap: null, runner: 'codex' } });
  const alpha = fleet.machines.find((m) => m.name === 'alpha');
  const beta = fleet.machines.find((m) => m.name === 'beta');
  assert.deepEqual([alpha.accounts, beta.accounts], [['main', 'team'], ['main']], 'the labels it lists, one or a list: the old single account is gone');
  assert.deepEqual(accountsOf(fleet, alpha), { claude: 'main', codex: 'team' });
  assert.deepEqual(accountsOf(fleet, beta), { claude: 'main' });
  assert.deepEqual(accountsOf(read('ok-whole').fleet, read('ok-whole').fleet.machines[0]), { claude: 'main' }, 'a fleet without runner: every account is Claude\'s');
});

test('1.2: a fleet without runner reads as before; a second account of one runner, a script account and an empty list are refused with their lines', () => {
  for (const name of ['ok-whole', 'ok-smallest', 'ok-blocks']) {
    const { fleet } = read(name);
    assert.ok(Object.values(fleet.accounts).every((a) => !('runner' in a)), name);
    assert.ok(fleet.machines.every((m) => m.accounts.length <= 1 && Object.keys(accountsOf(fleet, m)).every((runner) => runner === 'claude')), name);
  }
  for (const name of ['no-runners-shapes', 'only-runners-twice']) {
    const { fleet, problems } = readFleet(fixture(name).text);
    assert.equal(fleet, null);
    assertMarked(assert, fixture(name), problems);
  }
});
