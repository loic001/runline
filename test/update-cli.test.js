import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, readlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readUpdateArgs, updateMain } from '../src/update/cli.js';
import { cachePath } from '../src/update/check.js';
import { workplace } from './places.js';
import { release } from './update-places.js';

const BIN = join(import.meta.dirname, '../bin/runline.js');

function place(t, versions, { fleet = null, down = '' } = {}) {
  const w = workplace(t);
  const { source } = release(w.top, versions);
  const bin = join(w.top, 'fakebin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'ssh'), `#!/bin/sh
while [ "$1" != "--" ]; do shift; done
shift
host="$1"
shift
case " $FAKE_DOWN " in *" $host "*) echo "ssh: connect to host $host: Connection refused" >&2; exit 255 ;; esac
eval "home=\\$FAKE_HOME_${'$'}{host#dev@}"
exec env HOME="$home" sh -c "$*"
`);
  chmodSync(join(bin, 'ssh'), 0o755);
  const project = w.folder('project');
  if (fleet) {
    mkdirSync(join(project, '.runline'));
    writeFileSync(join(project, '.runline/fleet.yaml'), fleet);
  }
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, RUNLINE_SOURCE: source, FAKE_DOWN: down, FAKE_HOME_alpha: w.folder('home-alpha'), FAKE_HOME_beta: w.folder('home-beta') };
  const out = [];
  const err = [];
  const run = async (...args) => {
    out.length = 0;
    err.length = 0;
    const code = await updateMain(args, { print: (x) => out.push(x), complain: (x) => err.push(x), cwd: project, hostname: 'mac', home: w.home, env });
    return { code, out: out.join(''), err: err.join('') };
  };
  return { ...w, run, env, project, source };
}

const FLEET = `version: 1
coordinator: alpha
machines:
  alpha:
    ssh: dev@alpha
    root: /srv/atlas
  beta:
    ssh: dev@beta
    root: /srv/atlas
    runline: /opt/runline/bin/runline.js
    node: node
`;

test('options', () => {
  assert.deepEqual(readUpdateArgs([]), { check: false, here: false, help: false, to: null });
  assert.deepEqual(readUpdateArgs(['--to', 'v0.1.0', '--here']), { check: false, here: true, help: false, to: '0.1.0' });
  for (const [args, why] of [[['--to', '0.1'], /--to takes a version X\.Y\.Z, not 0\.1/], [['--to'], /--to/], [['--to', ''], /not nothing/], [['--check', '--to', '0.1.0'], /--check installs nothing/], [['--check', '--here'], /--check installs nothing/], [['now'], /takes no now/], [['--nothing'], /--nothing/]]) {
    assert.throws(() => readUpdateArgs(args), why, args.join(' '));
  }
});

test('bad options end with 2 and one short message, and nothing is installed', async (t) => {
  const p = place(t, ['0.1.0']);
  const got = await p.run('--to', 'x');
  assert.deepEqual([got.code, got.out], [2, '']);
  assert.match(got.err, /^--to takes a version X\.Y\.Z, not x\nTry runline update --help\n$/);
  assert.equal(existsSync(join(p.home, '.runline/versions')), false);
});

test('--check says what is out, or up to date, and installs nothing', async (t) => {
  const p = place(t, ['0.1.0']);
  assert.deepEqual(await p.run('--check'), { code: 0, out: 'up to date\n', err: '' });
  const newer = release(p.top, ['0.1.0', '0.2.0', '0.9.0']);
  p.env.RUNLINE_SOURCE = newer.source;
  const got = await p.run('--check');
  assert.deepEqual([got.code, got.out], [0, 'runline 0.9.0 is out (this is 0.1.0). runline update\n']);
  assert.equal(existsSync(join(p.home, '.runline/versions')), false);
  assert.equal(JSON.parse(readFileSync(cachePath(p.home), 'utf8')).latest, '0.9.0');
});

test('--check with a source that cannot be reached is one line and exit 1', async (t) => {
  const p = place(t, ['0.1.0']);
  p.env.RUNLINE_SOURCE = join(p.top, 'missing.git');
  const got = await p.run('--check');
  assert.deepEqual([got.code, got.out], [1, '']);
  assert.match(got.err, /^the check for a new version failed: .*\n$/);
});

test('update installs the latest here and on every machine of the fleet, says what changed and what to restart', async (t) => {
  const p = place(t, ['0.0.1', '0.1.0', '0.2.0'], { fleet: FLEET });
  const got = await p.run();
  assert.equal(got.code, 0, got.err + got.out);
  assert.equal(got.err, '');
  assert.match(got.out, /^here: 0\.2\.0 installed and current\n/);
  assert.match(got.out, /What changed, 0\.1\.0 to 0\.2\.0:\n\n## 0\.2\.0 \(2027-01-03\)\n\nChanges of 0\.2\.0\.\n\n/);
  assert.doesNotMatch(got.out, /Changes of 0\.1\.0/);
  const alpha = p.env.FAKE_HOME_alpha;
  assert.match(got.out, new RegExp(`alpha: 0\\.2\\.0 installed and current\\n  .runline/fleet.yaml says another path for runline there. Write: runline: ${alpha}/.runline/current/bin/runline.js\\n`));
  assert.match(got.out, /beta: 0\.2\.0 installed and current/);
  assert.match(got.out, /Restart what runs, to run the new version:\n  runline and runline work local, where you started them\n  runline work machine, on mac, beta\n  runline work coordinator, on alpha, last/);
  for (const home of [p.home, alpha, p.env.FAKE_HOME_beta]) assert.equal(readlinkSync(join(home, '.runline/current')), 'versions/0.2.0');
  assert.equal(existsSync(cachePath(p.home)), true);
});

test('the way back: --to installs an older version everywhere, and says what is left behind', async (t) => {
  const p = place(t, ['0.1.0', '0.2.0'], { fleet: FLEET });
  await p.run();
  const got = await p.run('--to', '0.1.0');
  assert.equal(got.code, 0, got.err);
  assert.match(got.out, /here: 0\.1\.0 installed and current\n\nGoing back from 0\.2\.0 to 0\.1\.0\. What you leave behind:\n\n## 0\.2\.0 \(2027-01-02\)\n\nChanges of 0\.2\.0\.\n/);
  for (const home of [p.home, p.env.FAKE_HOME_alpha, p.env.FAKE_HOME_beta]) assert.equal(readlinkSync(join(home, '.runline/current')), 'versions/0.1.0');
});

test('--here touches this machine only, and the other machines are not asked', async (t) => {
  const p = place(t, ['0.1.0', '0.2.0'], { fleet: FLEET });
  const got = await p.run('--here');
  assert.equal(got.code, 0, got.err);
  assert.doesNotMatch(got.out, /alpha|beta|coordinator/);
  assert.equal(existsSync(join(p.env.FAKE_HOME_alpha, '.runline')), false);
});

test('a machine that fails stops the update: exit 1, the ones after it untouched, and what to do', async (t) => {
  const p = place(t, ['0.1.0', '0.2.0'], { fleet: FLEET, down: 'dev@alpha' });
  const got = await p.run();
  assert.equal(got.code, 1);
  assert.match(got.out, /here: 0\.2\.0 installed and current/);
  assert.match(got.out, /alpha: failed: ssh failed: ssh: connect to host dev@alpha: Connection refused\n/);
  assert.match(got.err, /^Stopped at alpha\. Not touched: beta\. Run runline update again when it is fixed\.\n$/);
  assert.equal(existsSync(join(p.env.FAKE_HOME_beta, '.runline')), false);
  assert.doesNotMatch(got.out, /on alpha/);
});

test('no fleet file: this machine only, said. A refused fleet file: nothing is installed elsewhere, exit 1', async (t) => {
  const p = place(t, ['0.1.0', '0.2.0']);
  const got = await p.run();
  assert.deepEqual([got.code, got.out.includes('No .runline/fleet.yaml here: this machine only.')], [0, true]);
  const bad = place(t, ['0.1.0', '0.2.0'], { fleet: 'version: 1\nmachines:\n  alpha:\n    ssh: "x; reboot"\n' });
  const refused = await bad.run();
  assert.equal(refused.code, 1);
  assert.match(refused.err, /fleet\.yaml is refused/);
  assert.match(refused.err, /Nothing was installed on another machine\./);
});

test('a source without any tag, or a version that is not released, is said in one line', async (t) => {
  const p = place(t, ['0.1.0']);
  const none = await p.run('--to', '0.7.0');
  assert.equal(none.code, 1);
  assert.match(none.err, /^here: could not fetch 0\.7\.0/);
  assert.equal(existsSync(join(p.home, '.runline/current')), false);
});

test('the real command: runline update --check and runline upgrade --help, from bin', (t) => {
  const p = place(t, ['0.1.0']);
  const spawned = (...args) => spawnSync(process.execPath, [BIN, ...args], { cwd: p.project, env: { PATH: process.env.PATH, HOME: p.home, RUNLINE_SOURCE: p.source }, encoding: 'utf8', timeout: 60_000 });
  const check = spawned('update', '--check');
  assert.deepEqual([check.status, check.stdout, check.stderr], [0, 'up to date\n', '']);
  const help = spawned('upgrade', '--help');
  assert.deepEqual([help.status, help.stderr], [0, '']);
  for (const word of ['--check', '--to', '--here', 'upgrade']) assert.ok(help.stdout.includes(word), word);
  const bad = spawned('update', '--to', '1');
  assert.deepEqual([bad.status, bad.stdout], [2, '']);
});
