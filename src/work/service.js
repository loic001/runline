// `runline work service install|remove|status coordinator|machine`: run the coordinator or a machine as a
// service of this user, started at boot and again after any end: systemd --user on Linux, launchd on
// macOS. It runs ~/.runline/current, so it follows stable (docs/update.md), with the absolute path of
// the Node that installs it: a service never depends on a PATH or on nvm.

import { execFile } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const ROLES = ['coordinator', 'machine'];
const ACTIONS = ['install', 'remove', 'status'];

export const SERVICE_HELP = `runline work service: run the coordinator or a machine as a service of this user.

  runline work service install coordinator [--env-file <file>]... [-- <its options>]
  runline work service install machine [--env-file <file>]... [-- <its options>]
  runline work service status <coordinator|machine>
  runline work service remove <coordinator|machine>

It starts at boot and again 5 seconds after any end, from ~/.runline/current (so it follows the tested
runline by itself), in this folder, with this Node. An env file holds KEY=value lines (a token, a key),
read at install into a copy only this user reads, never printed: install again after a change. Linux: systemd --user, logs in journalctl --user -u
runline-<role>. macOS: launchd, logs in ~/.runline/logs/<role>.log.
`;

/** `{ action, role, envFiles, args }`; throws with words for the person. */
export function readServiceArgs(argv) {
  const cut = argv.indexOf('--');
  const own = cut < 0 ? argv : argv.slice(0, cut);
  const args = cut < 0 ? [] : argv.slice(cut + 1);
  const [action, role, ...rest] = own;
  if (!ACTIONS.includes(action)) throw new Error(`runline work service takes ${ACTIONS.join(', ')}, not ${action ?? 'nothing'}`);
  if (!ROLES.includes(role)) throw new Error(`runline work service ${action} takes coordinator or machine, not ${role ?? 'nothing'}`);
  const envFiles = [];
  for (let i = 0; i < rest.length; i += 1) {
    if (rest[i] === '--env-file' && rest[i + 1]) envFiles.push(rest[(i += 1)]);
    else throw new Error(`runline work service does not know ${rest[i]}: the options of the ${role} go after --`);
  }
  if (action !== 'install' && (envFiles.length || args.length)) throw new Error(`runline work service ${action} takes no other option`);
  return { action, role, envFiles, args };
}

/** The `KEY=value` lines of an env file; comments and blank lines are left, `export ` is allowed. */
export function readEnv(text) {
  const out = {};
  for (const [n, raw] of text.split('\n').entries()) {
    const line = raw.trim().replace(/^export\s+/, '');
    if (!line || line.startsWith('#')) continue;
    const found = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line);
    // the line may be a secret: only its number is said
    if (!found) throw new Error(`line ${n + 1} of the env file is not KEY=value`);
    out[found[1]] = found[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

const quote = (word) => (/^[\w./:@%+=,-]+$/.test(word) ? word : `"${word.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`);

/** The text of a systemd --user unit. */
export function systemdUnit({ role, node, entry, cwd, args, envFiles, path }) {
  return [
    '[Unit]',
    `Description=runline work ${role}`,
    'After=network-online.target',
    '',
    '[Service]',
    `WorkingDirectory=${cwd}`,
    // the PATH of the install: the agents need claude, git, ssh and the project's tools
    `Environment=${quote(`PATH=${path}`)}`,
    ...envFiles.map((file) => `EnvironmentFile=${file}`),
    `ExecStart=${[node, entry, 'work', role, ...args].map(quote).join(' ')}`,
    'Restart=always',
    'RestartSec=5',
    // a merge under way is given up at a stop and run again at the next start: no long wait is needed
    'TimeoutStopSec=30',
    '',
    '[Install]',
    'WantedBy=default.target',
    '',
  ].join('\n');
}

const xml = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/** The text of a launchd agent. `env`: the variables of the env files, read now. */
export function launchdPlist({ label, role, node, entry, cwd, args, env, log }) {
  const strings = (list) => list.map((s) => `    <string>${xml(s)}</string>`).join('\n');
  const vars = Object.entries(env).map(([k, v]) => `    <key>${xml(k)}</key>\n    <string>${xml(v)}</string>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${xml(label)}</string>
  <key>ProgramArguments</key>
  <array>
${strings([node, entry, 'work', role, ...args])}
  </array>
  <key>WorkingDirectory</key>
  <string>${xml(cwd)}</string>
  <key>EnvironmentVariables</key>
  <dict>
${vars}
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>5</integer>
  <key>StandardOutPath</key>
  <string>${xml(log)}</string>
  <key>StandardErrorPath</key>
  <string>${xml(log)}</string>
</dict>
</plist>
`;
}

/** Where each system keeps the service of a role. */
export function placesOf(role, { home, platform }) {
  if (platform === 'darwin') {
    const label = `io.runline.${role}`;
    return { kind: 'launchd', label, file: join(home, 'Library', 'LaunchAgents', `${label}.plist`), log: join(home, '.runline', 'logs', `${role}.log`) };
  }
  return { kind: 'systemd', unit: `runline-${role}`, file: join(home, '.config', 'systemd', 'user', `runline-${role}.service`) };
}

/** Gives the exit code. `exec(program, args)` runs systemctl, loginctl and launchctl; the tests replace it. */
export async function runService(argv, { print, complain, cwd = process.cwd(), home = homedir(), platform = process.platform, node = process.execPath, env = process.env, exec = (p, a) => run(p, a) }) {
  if (!argv.length || argv[0] === '--help' || argv[0] === '-h') {
    await print(SERVICE_HELP);
    return 0;
  }
  let options;
  try {
    options = readServiceArgs(argv);
  } catch (error) {
    await complain(`${error.message}\nTry runline work service --help\n`);
    return 2;
  }
  const { action, role } = options;
  const where = placesOf(role, { home, platform });
  const uid = () => String(process.getuid?.() ?? '');
  const say = async (program, args) => {
    try {
      return (await exec(program, args)).stdout ?? '';
    } catch (error) {
      throw new Error(`${program} ${args[0]} failed: ${String(error.stderr || error.message).trim().split('\n').at(-1)}`);
    }
  };

  try {
    if (action === 'status') {
      if (!existsSync(where.file)) return said(print, `no ${role} service here\n`);
      const out = where.kind === 'systemd'
        ? await say('systemctl', ['--user', 'status', '--no-pager', where.unit]).catch((error) => error.message)
        : await say('launchctl', ['print', `gui/${uid()}/${where.label}`]).catch((error) => error.message);
      return said(print, `${where.file}\n${out}`);
    }
    if (action === 'remove') {
      if (!existsSync(where.file)) return said(print, `no ${role} service here\n`);
      if (where.kind === 'systemd') {
        await say('systemctl', ['--user', 'disable', '--now', where.unit]).catch(() => '');
        rmSync(where.file);
        await say('systemctl', ['--user', 'daemon-reload']);
      } else {
        await say('launchctl', ['bootout', `gui/${uid()}/${where.label}`]).catch(() => '');
        rmSync(where.file);
      }
      return said(print, `the ${role} service is stopped and removed\n`);
    }

    const entry = join(home, '.runline', 'current', 'bin', 'runline.js');
    if (!existsSync(entry)) throw new Error(`${entry} is not there: install runline first, runline update --here`);
    if (typeof process.execve !== 'function' && node === process.execPath) await complain(`this Node (${process.version}) restarts into a new runline as a child process; 22.15 or later does it in place\n`);
    const files = options.envFiles.map((file) => resolve(cwd, file));
    const envOf = {};
    for (const file of files) Object.assign(envOf, readEnv(readFileSync(file, 'utf8')));
    const spec = { role, node, entry, cwd: resolve(cwd), args: options.args, envFiles: files, path: env.PATH ?? '/usr/local/bin:/usr/bin:/bin' };
    mkdirSync(join(where.file, '..'), { recursive: true });
    if (where.kind === 'systemd') {
      const copy = join(home, '.runline', 'service', `${role}.env`);
      mkdirSync(join(copy, '..'), { recursive: true });
      writeFileSync(copy, Object.entries(envOf).map(([k, v]) => `${k}=${quote(v)}\n`).join(''), { mode: 0o600 });
      chmodSync(copy, 0o600);
      writeFileSync(where.file, systemdUnit({ ...spec, envFiles: [copy] }));
      await say('systemctl', ['--user', 'daemon-reload']);
      await say('systemctl', ['--user', 'enable', '--now', where.unit]);
      await say('systemctl', ['--user', 'restart', where.unit]);
      // without linger the user's services stop at logout and do not start at boot
      const linger = await say('loginctl', ['show-user', env.USER ?? '', '-p', 'Linger']).catch(() => '');
      if (!/Linger=yes/.test(linger)) await complain(`to start it at boot, once: sudo loginctl enable-linger ${env.USER ?? '$USER'}\n`);
      return said(print, `the ${role} service runs: ${where.file}\nlogs: journalctl --user -u ${where.unit} -f\n`);
    }
    mkdirSync(join(where.log, '..'), { recursive: true });
    // the plist holds the values of the env files: only this user reads it
    writeFileSync(where.file, launchdPlist({ ...spec, label: where.label, env: { PATH: env.PATH ?? '/usr/bin:/bin', ...envOf }, log: where.log }));
    chmodSync(where.file, 0o600);
    await say('launchctl', ['bootout', `gui/${uid()}/${where.label}`]).catch(() => '');
    // bootout returns before launchd lets the label go: a bootstrap at once is refused, so it is tried again
    for (let tries = 1; ; tries += 1) {
      try {
        await say('launchctl', ['bootstrap', `gui/${uid()}`, where.file]);
        break;
      } catch (error) {
        if (tries >= 10) throw error;
        await new Promise((done) => setTimeout(done, 500 * tries));
      }
    }
    return said(print, `the ${role} service runs: ${where.file}\nlogs: ${where.log}\n`);
  } catch (error) {
    await complain(`${error.message}\n`);
    return 1;
  }
}

const said = async (print, text) => {
  await print(text);
  return 0;
};
