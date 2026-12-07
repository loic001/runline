// runline work service: the coordinator or a machine as a service of this user (src/work/service.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launchdPlist, readEnv, readServiceArgs, runService, systemdUnit } from '../../src/work/service.js';

const temp = () => mkdtempSync(join(tmpdir(), 'runline-service-'));

/** A home with runline installed, a folder to run in, and a fake systemctl / launchctl that records. */
function place() {
  const home = temp();
  mkdirSync(join(home, '.runline', 'current', 'bin'), { recursive: true });
  writeFileSync(join(home, '.runline', 'current', 'bin', 'runline.js'), '');
  const cwd = join(home, 'work');
  mkdirSync(cwd);
  const ran = [];
  const out = [];
  const io = {
    print: async (t) => out.push(t), complain: async (t) => out.push(t), cwd, home, node: '/opt/node/bin/node', env: { PATH: '/usr/bin:/bin:/opt/tools', USER: 'dev' },
    exec: async (program, args) => {
      ran.push([program, ...args]);
      return { stdout: program === 'loginctl' ? 'Linger=yes\n' : '' };
    },
  };
  return { home, cwd, ran, out, io };
}

test('options: an action, a role, env files, and the role\'s own options after --', () => {
  assert.deepEqual(readServiceArgs(['install', 'machine', '--env-file', 'a.env', '--', '--coordinator', 'rc']), { action: 'install', role: 'machine', envFiles: ['a.env'], args: ['--coordinator', 'rc'] });
  for (const [args, why] of [[['start', 'machine'], /takes install, remove, status/], [['install', 'page'], /coordinator or machine/], [['install', 'machine', '--coordinator', 'rc'], /after --/], [['status', 'machine', '--env-file', 'x'], /no other option/]]) {
    assert.throws(() => readServiceArgs(args), why, args.join(' '));
  }
});

test('an env file is KEY=value lines; comments, blanks, export and quotes are read, anything else is refused without its value', () => {
  assert.deepEqual(readEnv('# token\nexport A=1\n\nB="two words"\nC=\'x\'\n'), { A: '1', B: 'two words', C: 'x' });
  assert.throws(() => readEnv('A=1\nsk-secret-value'), (error) => error.message === 'line 2 of the env file is not KEY=value');
});

test('the unit runs ~/.runline/current with this Node, in this folder, with the PATH of the install, again after any end', () => {
  const unit = systemdUnit({ role: 'machine', node: '/opt/node/bin/node', entry: '/h/.runline/current/bin/runline.js', cwd: '/h/w', args: ['--coordinator', 'rc'], envFiles: ['/h/.runline/service/machine.env'], path: '/usr/bin:/bin' });
  for (const line of ['WorkingDirectory=/h/w', 'Environment=PATH=/usr/bin:/bin', 'EnvironmentFile=/h/.runline/service/machine.env', 'ExecStart=/opt/node/bin/node /h/.runline/current/bin/runline.js work machine --coordinator rc', 'Restart=always', 'WantedBy=default.target']) {
    assert.ok(unit.split('\n').includes(line), line);
  }
  const plist = launchdPlist({ label: 'io.runline.machine', role: 'machine', node: '/n', entry: '/e', cwd: '/w', args: ['--x', 'a&b'], env: { TOKEN: '<t>' }, log: '/l' });
  for (const part of ['<string>io.runline.machine</string>', '<string>a&amp;b</string>', '<key>TOKEN</key>', '<string>&lt;t&gt;</string>', '<key>KeepAlive</key>']) assert.ok(plist.includes(part), part);
});

test('install on Linux writes the unit and a private copy of the env, enables it and restarts it; remove takes it away', async () => {
  const { home, cwd, ran, io } = place();
  writeFileSync(join(cwd, 'machine.env'), 'export CLAUDE_CODE_OAUTH_TOKEN=tok-123\n');
  assert.equal(await runService(['install', 'machine', '--env-file', 'machine.env', '--', '--coordinator', 'rc'], { ...io, platform: 'linux' }), 0);
  const unit = readFileSync(join(home, '.config/systemd/user/runline-machine.service'), 'utf8');
  assert.match(unit, /ExecStart=\/opt\/node\/bin\/node .*\/\.runline\/current\/bin\/runline\.js work machine --coordinator rc/);
  const copy = join(home, '.runline/service/machine.env');
  assert.equal(readFileSync(copy, 'utf8'), 'CLAUDE_CODE_OAUTH_TOKEN=tok-123\n');
  assert.equal(statSync(copy).mode & 0o777, 0o600);
  assert.ok(!unit.includes('tok-123'), 'the token is not in the unit');
  assert.deepEqual(ran.filter(([p]) => p === 'systemctl').map((r) => r.slice(1).join(' ')), ['--user daemon-reload', '--user enable --now runline-machine', '--user restart runline-machine']);
  assert.equal(await runService(['remove', 'machine'], { ...io, platform: 'linux' }), 0);
  assert.equal(existsSync(join(home, '.config/systemd/user/runline-machine.service')), false);
});

test('install on macOS writes a launch agent only this user reads, and loads it', async () => {
  const { home, ran, io } = place();
  assert.equal(await runService(['install', 'coordinator'], { ...io, platform: 'darwin' }), 0);
  const file = join(home, 'Library/LaunchAgents/io.runline.coordinator.plist');
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.match(readFileSync(file, 'utf8'), /<string>\/usr\/bin:\/bin:\/opt\/tools<\/string>/);
  assert.ok(ran.some(([p, a]) => p === 'launchctl' && a === 'bootstrap'));
});

test('without runline installed under ~/.runline, nothing is written and it says what to do', async () => {
  const { home, io } = place();
  const fresh = temp();
  assert.equal(await runService(['install', 'machine'], { ...io, home: fresh, platform: 'linux' }), 1);
  assert.equal(existsSync(join(fresh, '.config')), false);
  assert.ok(home);
});

test('on macOS a bootstrap refused while launchd lets the old one go is tried again', async () => {
  const { io } = place();
  let refused = 2;
  const exec = async (program, args) => {
    if (program === 'launchctl' && args[0] === 'bootstrap' && refused-- > 0) throw Object.assign(new Error('failed'), { stderr: 'Bootstrap failed: 5: Input/output error' });
    return { stdout: '' };
  };
  assert.equal(await runService(['install', 'machine'], { ...io, exec, platform: 'darwin' }), 0);
  assert.equal(refused, -1);
});
