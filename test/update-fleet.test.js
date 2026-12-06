import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { execFileSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, readlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LAUNCHER, install, layout } from '../src/update/install.js';
import { SCRIPT, sshCommand, updateFleet, updateHost } from '../src/update/fleet.js';
import { workplace } from './places.js';
import { branch, short } from './update-places.js';

// ssh as the tests have it: the options and the host are dropped, the command runs here with another HOME,
// and the arguments are joined with spaces as the remote shell would read them.
function fakeSsh(top) {
  const bin = join(top, 'fakebin');
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, 'ssh'), `#!/bin/sh
while [ "$1" != "--" ]; do shift; done
shift
host="$1"
shift
echo "$host" >> "$FAKE_SSH_LOG"
case " $FAKE_SSH_DOWN " in *" $host "*) echo "ssh: connect to host $host port 22: Connection refused" >&2; exit 255 ;; esac
eval "home=\\$FAKE_HOME_$(echo "$host" | tr -c 'a-z0-9\\n' _)"
exec env HOME="$home" sh -c "$*"
`);
  chmodSync(join(bin, 'ssh'), 0o755);
  return bin;
}

const machine = (name, extra = {}) => ({ name, local: false, ssh: `dev@${name}`, root: '/srv/x', node: 'node', every: 15, ...extra });

function fleetPlace(t, count, names = ['alpha']) {
  const { top, home, folder } = workplace(t);
  const { source, commits } = branch(top, count);
  const bin = fakeSsh(top);
  const log = join(top, 'ssh.log');
  writeFileSync(log, '');
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, FAKE_SSH_LOG: log, FAKE_SSH_DOWN: '' };
  const homes = {};
  for (const name of names) {
    homes[name] = folder(`home-${name}`);
    env[`FAKE_HOME_dev_${name}`] = homes[name];
  }
  return { top, home, source, commits, env, homes, log, hosts: names.map((n) => machine(n)) };
}

const tree = (dir, at = '') => readdirSync(join(dir, at), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? tree(dir, join(at, e.name)) : [join(at, e.name)])).sort();

const X = 'abcdef012345';

test('the script is fixed text: the commit and the node are its arguments, never in it', () => {
  const [program, args] = sshCommand(machine('alpha', { node: '/opt/node/bin/node' }), X);
  assert.equal(program, 'ssh');
  assert.deepEqual(args.slice(0, 6), ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', '--', 'dev@alpha']);
  assert.deepEqual([args[6], args[7]], ['sh', '-c']);
  assert.deepEqual(args.slice(9), ['sh', `'${X}'`, "'/opt/node/bin/node'"]);
  assert.equal(args[8].includes(X), false);
  assert.equal(args[8], `'${SCRIPT.replaceAll("'", "'\\''")}'`);
  assert.doesNotMatch(SCRIPT, /[0-9a-f]{12}/);
});

test('nothing but the name of a commit (12 hex digits), and a plain node, reaches the command', () => {
  for (const bad of ['0.2.0', 'abcdef01234', 'abcdef0123456', 'ABCDEF012345', `${X}; reboot`, '$(id)', '`id`', `${X}'`, 'main', '', 'a'.repeat(40)]) assert.throws(() => sshCommand(machine('a'), bad), /is not the name of a commit/, bad);
  for (const node of ['node; reboot', '$(id)', '/opt/../bin/node', 'nodejs', '/a b/node']) assert.throws(() => sshCommand(machine('a', { node }), X), /node is node/, node);
});

test('a real run: the copy of here lands on the other machine as an install there, with its REVISION, and it runs', async (t) => {
  const p = fleetPlace(t, 2);
  const { name, revision } = await install({ home: p.home, source: p.source });
  const seen = [];
  const results = await updateFleet({ hosts: p.hosts, version: name, home: p.home, env: p.env, onMachine: (r) => seen.push(r.name) });
  const there = p.homes.alpha;
  assert.deepEqual(results, [{ name: 'alpha', ok: true, home: there, line: join(there, '.runline/current/bin/runline.js') }]);
  assert.deepEqual(seen, ['alpha']);
  assert.equal(readlinkSync(join(there, '.runline/current')), `versions/${name}`);
  assert.deepEqual(tree(join(there, '.runline/versions', name)), tree(join(p.home, '.runline/versions', name)));
  assert.equal(readFileSync(join(there, '.runline/versions', name, 'REVISION'), 'utf8'), `${revision}\n`);
  assert.equal(readFileSync(join(there, '.runline/bin/runline'), 'utf8'), LAUNCHER);
  const out = execFileSync(join(there, '.runline/bin/runline'), ['--version'], { encoding: 'utf8', env: { PATH: p.env.PATH, HOME: there, RUNLINE_UPDATE_CHECK: 'off' } });
  assert.match(out, /^\d+\.\d+\.\d+\n$/);
  assert.deepEqual(readdirSync(join(there, '.runline')).sort(), ['bin', 'current', 'versions']);
});

test('the line to write is not said when fleet.yaml already has it, and the machine is told by its own $HOME', async (t) => {
  const p = fleetPlace(t, 1);
  const { name } = await install({ home: p.home, source: p.source });
  const right = join(p.homes.alpha, '.runline/current/bin/runline.js');
  const [result] = await updateFleet({ hosts: [machine('alpha', { runline: right })], version: name, home: p.home, env: p.env });
  assert.deepEqual(result, { name: 'alpha', ok: true, home: p.homes.alpha });
});

test('twice is the same; the machine keeps its two last installs, the way back included', async (t) => {
  const p = fleetPlace(t, 3);
  const there = join(p.homes.alpha, '.runline');
  const [c0, c1, c2] = p.commits;
  const go = async (revision) => {
    const { name } = await install({ home: p.home, source: p.source, revision });
    return updateFleet({ hosts: p.hosts, version: name, home: p.home, env: p.env });
  };
  await go(c0);
  await go(c1);
  const before = tree(there);
  await go(c1);
  assert.deepEqual(tree(there), before);
  await go(c2);
  assert.deepEqual(readdirSync(join(there, 'versions')).sort(), [short(c1), short(c2)].sort());
  await go(c0);
  assert.deepEqual([readdirSync(join(there, 'versions')).sort(), readlinkSync(join(there, 'current'))], [[short(c0), short(c2)].sort(), `versions/${short(c0)}`]);
});

test('a copy that is not the commit named, or does not prove itself there, changes nothing there and leaves no .part', async (t) => {
  const p = fleetPlace(t, 1);
  const { name } = await install({ home: p.home, source: p.source });
  await updateFleet({ hosts: p.hosts, version: name, home: p.home, env: p.env });
  const there = join(p.homes.alpha, '.runline');
  const before = tree(there);
  const versions = join(p.home, '.runline/versions');
  // a copy whose REVISION names another commit
  cpSync(join(versions, name), join(versions, 'abcdef012345'), { recursive: true });
  const [named] = await updateFleet({ hosts: p.hosts, version: 'abcdef012345', home: p.home, env: p.env });
  assert.deepEqual([named.ok, named.error], [false, 'the update there failed (exit 1): the copy sent is not abcdef012345']);
  // a copy of the right commit that does not run
  cpSync(join(versions, name), join(versions, 'fedcba987654'), { recursive: true });
  writeFileSync(join(versions, 'fedcba987654/REVISION'), `fedcba987654${'0'.repeat(28)}\n`);
  writeFileSync(join(versions, 'fedcba987654/bin/runline.js'), 'process.exit(3);\n');
  const [broken] = await updateFleet({ hosts: p.hosts, version: 'fedcba987654', home: p.home, env: p.env });
  assert.equal(broken.ok, false);
  assert.match(broken.error, /fedcba987654 does not run with node/);
  assert.deepEqual(tree(there), before);
  assert.equal(readlinkSync(join(there, 'current')), `versions/${name}`);
});

test('it stops at the first machine that fails, and says why', async (t) => {
  const p = fleetPlace(t, 1, ['alpha', 'beta', 'gamma']);
  const { name } = await install({ home: p.home, source: p.source });
  const results = await updateFleet({ hosts: [{ name: 'here', local: true }, ...p.hosts], version: name, home: p.home, env: { ...p.env, FAKE_SSH_DOWN: 'dev@beta' } });
  assert.deepEqual(results.map((r) => [r.name, r.ok]), [['alpha', true], ['beta', false]]);
  assert.match(results[1].error, /^ssh failed: ssh: connect to host dev@beta port 22: Connection refused/);
  assert.deepEqual(readFileSync(p.log, 'utf8').trim().split('\n'), ['dev@alpha', 'dev@beta']);
  assert.equal(existsSync(join(p.homes.gamma, '.runline')), false);
});

// the same, with a spawn that plays the children
function fakeStart({ ssh = {}, tar = {} } = {}) {
  const calls = [];
  const start = (program, args, options) => {
    const spec = program === 'tar' ? tar : ssh;
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.stdin = new PassThrough();
    child.kill = (signal) => { child.killed = signal; setImmediate(() => child.emit('close', null)); };
    calls.push({ program, args, options, child });
    setImmediate(() => {
      if (spec.fail) return child.emit('error', Object.assign(new Error('spawn'), { code: spec.fail }));
      if (spec.out) child.stdout.write(spec.out);
      if (spec.err) child.stderr.write(spec.err);
      if (!spec.hang) setImmediate(() => child.emit('close', spec.code ?? 0));
    });
    return child;
  };
  return { start, calls };
}
const run = (fake, host = machine('alpha'), more = {}) => updateHost(host, X, { home: '/h', start: fake.start, ...more });

test('what a machine says is read: its home is the last line, and a machine that says nothing is a failure', async () => {
  assert.deepEqual(await run(fakeStart({ ssh: { out: 'noise\n/home/dev\n' } })), { name: 'alpha', ok: true, home: '/home/dev', line: '/home/dev/.runline/current/bin/runline.js' });
  assert.match((await run(fakeStart({ ssh: { out: '' } }))).error, /did not say its home/);
  assert.match((await run(fakeStart({ ssh: { out: 'relative\n' } }))).error, /did not say its home/);
});

test('failures are said in words: ssh, the script, tar, a missing program, a machine that hangs', async () => {
  assert.match((await run(fakeStart({ ssh: { code: 255, err: 'Permission denied (publickey).\n' } }))).error, /^ssh failed: Permission denied/);
  assert.match((await run(fakeStart({ ssh: { code: 1, err: `a\n${X} does not run with node\n` } }))).error, /^the update there failed \(exit 1\): abcdef012345 does not run with node$/);
  assert.match((await run(fakeStart({ ssh: { out: '/h\n' }, tar: { code: 2 } }))).error, /could not pack abcdef012345 \(tar exit 2\)/);
  assert.match((await run(fakeStart({ ssh: { fail: 'ENOENT' } }))).error, /ssh is not installed here/);
  assert.match((await run(fakeStart({ tar: { fail: 'ENOENT' }, ssh: { hang: true } }))).error, /tar cannot be started/);
  const hung = fakeStart({ ssh: { hang: true } });
  assert.match((await run(hung, machine('alpha'), { timeoutMs: 20 })).error, /no end after 0 s/);
  assert.equal(hung.calls.find((c) => c.program === 'ssh').child.killed, 'SIGKILL');
});

test('tar and ssh are started without a shell, tar of the install of here, streamed into ssh', async () => {
  const fake = fakeStart({ ssh: { out: '/h\n' } });
  await run(fake);
  const [tar, ssh] = fake.calls;
  assert.deepEqual([tar.program, tar.args], ['tar', ['-C', `/h/.runline/versions/${X}`, '-cf', '-', '.']]);
  assert.equal(ssh.program, 'ssh');
  assert.equal(ssh.options.shell, undefined);
  assert.equal(tar.options.shell, undefined);
  assert.deepEqual(ssh.options.stdio, ['pipe', 'pipe', 'pipe']);
});

test('a machine with a bad node or a bad commit fails before anything is started', async () => {
  const fake = fakeStart();
  assert.match((await run(fake, machine('alpha', { node: 'x; reboot' }))).error, /node is node/);
  assert.match((await updateHost(machine('alpha'), '0.2.0', { home: '/h', start: fake.start })).error, /is not the name of a commit/);
  assert.equal(fake.calls.length, 0);
});
