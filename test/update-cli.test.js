import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, readlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readUpdateArgs, updateMain } from '../src/update/cli.js';
import { cachePath } from '../src/update/check.js';
import { workplace } from './places.js';
import { branch, short } from './update-places.js';

const BIN = join(import.meta.dirname, '../bin/runline.js');

function place(t, count, { fleet = null, down = '', current = null } = {}) {
  const w = workplace(t);
  const main = branch(w.top, count);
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
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, RUNLINE_SOURCE: main.source, FAKE_DOWN: down, FAKE_HOME_alpha: w.folder('home-alpha'), FAKE_HOME_beta: w.folder('home-beta') };
  const out = [];
  const err = [];
  const p = { ...w, env, project, main, source: main.source, current };
  p.run = async (...args) => {
    out.length = 0;
    err.length = 0;
    const code = await updateMain(args, { print: (x) => out.push(x), complain: (x) => err.push(x), cwd: project, hostname: 'mac', home: w.home, env, current: p.current });
    return { code, out: out.join(''), err: err.join('') };
  };
  return p;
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

const A = 'a'.repeat(40);

test('options', () => {
  assert.deepEqual(readUpdateArgs([]), { check: false, here: false, help: false, to: null });
  assert.deepEqual(readUpdateArgs(['--to', ` ${A.toUpperCase()} `, '--here']), { check: false, here: true, help: false, to: A });
  for (const [args, why] of [[['--to', '0.1.0'], /--to takes a commit of 40 hex digits, not 0\.1\.0/], [['--to', 'abc123'], /not abc123/], [['--to'], /--to/], [['--to', ''], /not nothing/], [['--check', '--to', A], /--check installs nothing/], [['--check', '--here'], /--check installs nothing/], [['now'], /takes no now/], [['--nothing'], /--nothing/]]) {
    assert.throws(() => readUpdateArgs(args), why, args.join(' '));
  }
});

test('bad options end with 2 and one short message, and nothing is installed', async (t) => {
  const p = place(t, 1);
  const got = await p.run('--to', 'x');
  assert.deepEqual([got.code, got.out], [2, '']);
  assert.equal(got.err, '--to takes a commit of 40 hex digits, not x\nTry runline update --help\n');
  assert.equal(existsSync(join(p.home, '.runline/versions')), false);
});

test('--check says main moved, or up to date, or that a clone does not update itself, and installs nothing', async (t) => {
  const p = place(t, 1);
  const [first] = p.main.commits;
  p.current = first;
  assert.deepEqual(await p.run('--check'), { code: 0, out: 'up to date\n', err: '' });
  const next = p.main.commit();
  const got = await p.run('--check');
  assert.deepEqual([got.code, got.out, got.err], [0, `runline ${short(next)} is on main (this is ${short(first)}). runline update\n`, '']);
  assert.equal(JSON.parse(readFileSync(cachePath(p.home), 'utf8')).latest, next);
  p.current = null;
  assert.deepEqual(await p.run('--check'), { code: 0, out: `main is at ${short(next)}; this runline is a clone you work in, it does not update itself\n`, err: '' });
  assert.equal(existsSync(join(p.home, '.runline/versions')), false);
});

test('--check with a source that cannot be reached is one line and exit 1', async (t) => {
  const p = place(t, 1);
  p.env.RUNLINE_SOURCE = join(p.top, 'missing.git');
  const got = await p.run('--check');
  assert.deepEqual([got.code, got.out], [1, '']);
  assert.match(got.err, /^the check for a new version failed: .*\n$/);
});

test('update installs the head of main here and on every machine of the fleet, and says what follows', async (t) => {
  const p = place(t, 2, { fleet: FLEET });
  const head = short(p.main.commits[1]);
  const got = await p.run();
  assert.equal(got.code, 0, got.err + got.out);
  assert.equal(got.err, '');
  assert.match(got.out, new RegExp(`^here: ${head} installed and current\\n`));
  const alpha = p.env.FAKE_HOME_alpha;
  assert.ok(got.out.includes(`alpha: ${head} installed and current\n  .runline/fleet.yaml says another path for runline there. Write: runline: ${alpha}/.runline/current/bin/runline.js\n`), got.out);
  assert.ok(got.out.includes(`beta: ${head} installed and current\n`), got.out);
  assert.match(got.out, /What runs follows:\n  runline work coordinator and runline work machine started from ~\/\.runline restart into it by themselves within 5 minutes \(mac, alpha, beta\), a machine once its attempts end\n  restart by hand: runline \(the page\), runline work local, and anything started from another path than ~\/\.runline\n  by hand, the coordinator on alpha last/);
  for (const home of [p.home, alpha, p.env.FAKE_HOME_beta]) assert.equal(readlinkSync(join(home, '.runline/current')), `versions/${head}`);
  assert.equal(JSON.parse(readFileSync(cachePath(p.home), 'utf8')).latest, p.main.commits[1]);
});

test('the way back: --to installs an older commit everywhere, and says what it replaced', async (t) => {
  const p = place(t, 2, { fleet: FLEET });
  const [old, head] = p.main.commits;
  await p.run();
  const got = await p.run('--to', old);
  assert.equal(got.code, 0, got.err);
  assert.match(got.out, new RegExp(`^here: ${short(old)} installed and current \\(was ${short(head)}\\)\\n`));
  for (const home of [p.home, p.env.FAKE_HOME_alpha, p.env.FAKE_HOME_beta]) assert.equal(readlinkSync(join(home, '.runline/current')), `versions/${short(old)}`);
  const again = await p.run('--to', old);
  assert.match(again.out, new RegExp(`^here: ${short(old)} was in place and current\\n`));
});

test('--here touches this machine only, and the other machines are not asked', async (t) => {
  const p = place(t, 2, { fleet: FLEET });
  const got = await p.run('--here');
  assert.equal(got.code, 0, got.err);
  assert.doesNotMatch(got.out, /alpha|beta|coordinator on/);
  assert.equal(readlinkSync(join(p.home, '.runline/current')), `versions/${short(p.main.commits[1])}`);
  assert.equal(existsSync(join(p.env.FAKE_HOME_alpha, '.runline')), false);
});

test('a machine that fails stops the update: exit 1, the ones after it untouched, and what to do', async (t) => {
  const p = place(t, 1, { fleet: FLEET, down: 'dev@alpha' });
  const head = short(p.main.commits[0]);
  const got = await p.run();
  assert.equal(got.code, 1);
  assert.match(got.out, new RegExp(`here: ${head} installed and current`));
  assert.match(got.out, /alpha: failed: ssh failed: ssh: connect to host dev@alpha: Connection refused\n/);
  assert.equal(got.err, 'Stopped at alpha. Not touched: beta. Run runline update again when it is fixed.\n');
  assert.equal(existsSync(join(p.env.FAKE_HOME_beta, '.runline')), false);
  assert.doesNotMatch(got.out, /coordinator on alpha/);
});

test('no fleet file: this machine only, said. A refused fleet file: nothing is installed elsewhere, exit 1', async (t) => {
  const p = place(t, 1);
  const got = await p.run();
  assert.deepEqual([got.code, got.out.includes('No .runline/fleet.yaml here: this machine only.')], [0, true]);
  const bad = place(t, 1, { fleet: 'version: 1\nmachines:\n  alpha:\n    ssh: "x; reboot"\n' });
  const refused = await bad.run();
  assert.equal(refused.code, 1);
  assert.match(refused.err, /fleet\.yaml is refused/);
  assert.match(refused.err, /Nothing was installed on another machine\./);
});

test('a commit that is not on the source, or a broken head of main, is said in one line and changes nothing', async (t) => {
  const p = place(t, 1);
  const none = await p.run('--to', A);
  assert.equal(none.code, 1);
  assert.match(none.err, /^here: could not fetch aaaaaaaaaaaa/);
  assert.equal(existsSync(join(p.home, '.runline/current')), false);
  await p.run('--here');
  p.main.commit({ broken: true });
  const broken = await p.run();
  assert.equal(broken.code, 1);
  assert.match(broken.err, /^here: [0-9a-f]{12} does not run\n$/);
  assert.equal(readlinkSync(join(p.home, '.runline/current')), `versions/${short(p.main.commits[0])}`);
});

test('the real command: runline update --check and runline upgrade --help, from bin', (t) => {
  const p = place(t, 1);
  const spawned = (...args) => spawnSync(process.execPath, [BIN, ...args], { cwd: p.project, env: { PATH: process.env.PATH, HOME: p.home, RUNLINE_SOURCE: p.source }, encoding: 'utf8', timeout: 60_000 });
  const check = spawned('update', '--check');
  assert.deepEqual([check.status, check.stdout, check.stderr], [0, `main is at ${short(p.main.commits[0])}; this runline is a clone you work in, it does not update itself\n`, '']);
  const help = spawned('upgrade', '--help');
  assert.deepEqual([help.status, help.stderr], [0, '']);
  for (const word of ['--check', '--to <commit>', '--here', 'upgrade', 'main', 'RUNLINE_UPDATE_CHECK=off']) assert.ok(help.stdout.includes(word), word);
  const bad = spawned('update', '--to', '1');
  assert.deepEqual([bad.status, bad.stdout], [2, '']);
});
