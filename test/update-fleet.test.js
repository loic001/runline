import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, readlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LAUNCHER, install, layout } from '../src/update/install.js';
import { SCRIPT, sshCommand, updateFleet, updateHost } from '../src/update/fleet.js';
import { workplace } from './places.js';
import { release } from './update-places.js';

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

function fleetPlace(t, versions, names = ['alpha']) {
  const { top, home, folder } = workplace(t);
  const { source } = release(top, versions);
  const bin = fakeSsh(top);
  const log = join(top, 'ssh.log');
  writeFileSync(log, '');
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, FAKE_SSH_LOG: log, FAKE_SSH_DOWN: '' };
  const homes = {};
  for (const name of names) {
    homes[name] = folder(`home-${name}`);
    env[`FAKE_HOME_dev_${name}`] = homes[name];
  }
  return { top, home, source, env, homes, log, hosts: names.map((n) => machine(n)) };
}

const tree = (dir, at = '') => readdirSync(join(dir, at), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? tree(dir, join(at, e.name)) : [join(at, e.name)])).sort();

test('the script is fixed text: the version and the node are its arguments, never in it', () => {
  const [program, args] = sshCommand(machine('alpha', { node: '/opt/node/bin/node' }), '0.2.0');
  assert.equal(program, 'ssh');
  assert.deepEqual(args.slice(0, 6), ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', '--', 'dev@alpha']);
  assert.deepEqual([args[6], args[7]], ['sh', '-c']);
  assert.deepEqual(args.slice(9), ['sh', "'0.2.0'", "'/opt/node/bin/node'"]);
  assert.equal(args[8].includes('0.2.0'), false);
  assert.equal(args[8], `'${SCRIPT.replaceAll("'", "'\\''")}'`);
  assert.doesNotMatch(SCRIPT, /0\.\d+\.\d+/);
});

test('nothing but a version X.Y.Z, and a plain node, reaches the command', () => {
  for (const bad of ['0.2', '0.2.0; reboot', '$(id)', '`id`', "0.2.0'", 'latest', '']) assert.throws(() => sshCommand(machine('a'), bad), /not a version/, bad);
  for (const node of ["node; reboot", '$(id)', '/opt/../bin/node', 'nodejs', "/a b/node"]) assert.throws(() => sshCommand(machine('a', { node }), '0.2.0'), /node is node/, node);
});

test('a real run: the copy of here lands on the other machine as an install there, and it runs', async (t) => {
  const p = fleetPlace(t, ['0.1.0', '0.2.0']);
  await install({ home: p.home, source: p.source, version: '0.2.0' });
  const seen = [];
  const results = await updateFleet({ hosts: p.hosts, version: '0.2.0', home: p.home, env: p.env, onMachine: (r) => seen.push(r.name) });
  const there = p.homes.alpha;
  assert.deepEqual(results, [{ name: 'alpha', ok: true, home: there, line: join(there, '.runline/current/bin/runline.js') }]);
  assert.deepEqual(seen, ['alpha']);
  assert.equal(readlinkSync(join(there, '.runline/current')), 'versions/0.2.0');
  assert.deepEqual(tree(join(there, '.runline/versions/0.2.0')), tree(join(p.home, '.runline/versions/0.2.0')));
  assert.equal(readFileSync(join(there, '.runline/bin/runline'), 'utf8'), LAUNCHER);
  assert.equal(readFileSync(join(there, '.runline/versions/0.2.0/package.json'), 'utf8'), readFileSync(join(p.home, '.runline/versions/0.2.0/package.json'), 'utf8'));
  const out = await import('node:child_process').then(({ execFileSync }) => execFileSync(join(there, '.runline/bin/runline'), ['--version'], { encoding: 'utf8', env: { PATH: p.env.PATH, HOME: there } }));
  assert.equal(out.trim(), '0.2.0');
  assert.deepEqual(readdirSync(join(there, '.runline')).sort(), ['bin', 'current', 'versions']);
});

test('the line to write is not said when fleet.yaml already has it, and the machine is told by its own $HOME', async (t) => {
  const p = fleetPlace(t, ['0.1.0']);
  await install({ home: p.home, source: p.source, version: '0.1.0' });
  const right = join(p.homes.alpha, '.runline/current/bin/runline.js');
  const [result] = await updateFleet({ hosts: [machine('alpha', { runline: right })], version: '0.1.0', home: p.home, env: p.env });
  assert.deepEqual(result, { name: 'alpha', ok: true, home: p.homes.alpha });
});

test('twice is the same; the machine keeps its two last versions, the way back included', async (t) => {
  const p = fleetPlace(t, ['0.1.0', '0.2.0', '0.3.0']);
  const there = join(p.homes.alpha, '.runline');
  const go = async (version) => {
    await install({ home: p.home, source: p.source, version });
    return updateFleet({ hosts: p.hosts, version, home: p.home, env: p.env });
  };
  await go('0.1.0');
  await go('0.2.0');
  const before = tree(there);
  await go('0.2.0');
  assert.deepEqual(tree(there), before);
  await go('0.3.0');
  assert.deepEqual(readdirSync(join(there, 'versions')).sort(), ['0.2.0', '0.3.0']);
  await go('0.1.0');
  assert.deepEqual([readdirSync(join(there, 'versions')).sort(), readlinkSync(join(there, 'current'))], [['0.1.0', '0.3.0'], 'versions/0.1.0']);
});

test('a copy that does not prove itself there changes nothing there and leaves no .part', async (t) => {
  const p = fleetPlace(t, ['0.1.0']);
  await install({ home: p.home, source: p.source, version: '0.1.0' });
  await updateFleet({ hosts: p.hosts, version: '0.1.0', home: p.home, env: p.env });
  const there = join(p.homes.alpha, '.runline');
  const before = tree(there);
  // a version that says it is another
  cpSync(join(p.home, '.runline/versions/0.1.0'), join(p.home, '.runline/versions/0.2.0'), { recursive: true });
  const [result] = await updateFleet({ hosts: p.hosts, version: '0.2.0', home: p.home, env: p.env });
  assert.equal(result.ok, false);
  assert.match(result.error, /does not run as 0\.2\.0/);
  assert.deepEqual(tree(there), before);
  assert.equal(readlinkSync(join(there, 'current')), 'versions/0.1.0');
});

test('it stops at the first machine that fails, and says why', async (t) => {
  const p = fleetPlace(t, ['0.1.0'], ['alpha', 'beta', 'gamma']);
  await install({ home: p.home, source: p.source, version: '0.1.0' });
  const results = await updateFleet({ hosts: [{ name: 'here', local: true }, ...p.hosts], version: '0.1.0', home: p.home, env: { ...p.env, FAKE_SSH_DOWN: 'dev@beta' } });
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
const run = (fake, host = machine('alpha'), more = {}) => updateHost(host, '0.2.0', { home: '/h', start: fake.start, ...more });

test('what a machine says is read: its home is the last line, and a machine that says nothing is a failure', async () => {
  assert.deepEqual(await run(fakeStart({ ssh: { out: 'noise\n/home/dev\n' } })), { name: 'alpha', ok: true, home: '/home/dev', line: '/home/dev/.runline/current/bin/runline.js' });
  assert.match((await run(fakeStart({ ssh: { out: '' } }))).error, /did not say its home/);
  assert.match((await run(fakeStart({ ssh: { out: 'relative\n' } }))).error, /did not say its home/);
});

test('failures are said in words: ssh, the script, tar, a missing program, a machine that hangs', async () => {
  assert.match((await run(fakeStart({ ssh: { code: 255, err: 'Permission denied (publickey).\n' } }))).error, /^ssh failed: Permission denied/);
  assert.match((await run(fakeStart({ ssh: { code: 1, err: 'a\n0.2.0 does not run as 0.2.0 with node\n' } }))).error, /^the update there failed \(exit 1\): 0\.2\.0 does not run/);
  assert.match((await run(fakeStart({ ssh: { out: '/h\n' }, tar: { code: 2 } }))).error, /could not pack 0\.2\.0 \(tar exit 2\)/);
  assert.match((await run(fakeStart({ ssh: { fail: 'ENOENT' } }))).error, /ssh is not installed here/);
  assert.match((await run(fakeStart({ tar: { fail: 'ENOENT' }, ssh: { hang: true } }))).error, /tar cannot be started/);
  const hung = fakeStart({ ssh: { hang: true } });
  assert.match((await run(hung, machine('alpha'), { timeoutMs: 20 })).error, /no end after 0 s/);
  assert.equal(hung.calls.find((c) => c.program === 'ssh').child.killed, 'SIGKILL');
});

test('tar and ssh are started without a shell, tar of the version of here, streamed into ssh', async () => {
  const fake = fakeStart({ ssh: { out: '/h\n' } });
  await run(fake);
  const [tar, ssh] = fake.calls;
  assert.deepEqual([tar.program, tar.args], ['tar', ['-C', '/h/.runline/versions/0.2.0', '-cf', '-', '.']]);
  assert.equal(ssh.program, 'ssh');
  assert.equal(ssh.options.shell, undefined);
  assert.equal(tar.options.shell, undefined);
  assert.deepEqual(ssh.options.stdio, ['pipe', 'pipe', 'pipe']);
});

test('a machine with a bad node or a bad version fails before anything is started', async () => {
  const fake = fakeStart();
  assert.match((await run(fake, machine('alpha', { node: 'x; reboot' }))).error, /node is node/);
  assert.equal(fake.calls.length, 0);
});
