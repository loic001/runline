// `runline update` (or `upgrade`): install the latest version here, then on every machine of the fleet.

import { readFileSync } from 'node:fs';
import { homedir, hostname as hostnameOf } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { loadHosts } from '../hosts/config.js';
import { currentVersion, refresh, sourceOf } from './check.js';
import { updateFleet } from './fleet.js';
import { install, layout } from './install.js';
import { between, compare, plain } from './version.js';
import { noticeLine } from './watch.js';

export const UPDATE_HELP = `runline update: install the latest version of runline, here and on every machine of the fleet.

  runline update            check, install here, then on each machine of .runline/fleet.yaml
    --check                 check now, say what is out, install nothing
    --to <X.Y.Z>            install that version instead, older or newer: the way back
    --here                  this machine only
    --help

runline upgrade is the same command. A running runline keeps its version until you restart it.
RUNLINE_UPDATE_CHECK=off turns the daily check off; this command checks when you run it.
`;

/** Throws with words for the person. */
export function readUpdateArgs(args) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { check: { type: 'boolean', default: false }, here: { type: 'boolean', default: false }, to: { type: 'string' }, help: { type: 'boolean', short: 'h', default: false } } });
  if (positionals.length) throw new Error(`runline update takes no ${positionals[0].slice(0, 40)}`);
  const to = values.to === undefined ? null : plain(values.to);
  if (values.to !== undefined && !to) throw new Error(`--to takes a version X.Y.Z, not ${values.to.slice(0, 40) || 'nothing'}`);
  if (values.check && to) throw new Error('--check installs nothing, so --to has nothing to do with it');
  if (values.check && values.here) throw new Error('--check installs nothing, so --here has nothing to do with it');
  return { check: values.check, here: values.here, help: values.help, to };
}

/** Gives the exit code: 0, 1 when a machine failed, 2 for options. Everything is injected, so tests choose it. */
export async function updateMain(args, { print, complain, cwd = process.cwd(), hostname = hostnameOf(), home = homedir(), env = process.env, now = Date.now, ...more }) {
  let options;
  try {
    options = readUpdateArgs(args);
  } catch (error) {
    await complain(`${error.message}\nTry runline update --help\n`);
    return 2;
  }
  if (options.help) return said(print(UPDATE_HELP));
  const current = currentVersion();
  const source = sourceOf(env);

  // This command is the check the person asked for: the day and the switch do not apply.
  const checked = await refresh({ home, env, now, current, source, force: true, git: more.git });
  if (options.check) {
    if (checked.error) return fail(complain, checked.error);
    return said(print(checked.notice ? `${noticeLine(checked.notice)}\n` : 'up to date\n'));
  }
  let target = options.to;
  if (!target) {
    if (checked.error) return fail(complain, checked.error);
    const latest = readLatest(home);
    if (!latest) return fail(complain, `no version is released at ${source}`);
    target = latest;
  }

  const here = await install({ home, source, version: target, git: more.git }).catch((error) => ({ error }));
  if (here.error) return fail(complain, `here: ${here.error.message}`);
  await print(`here: ${here.fetched ? `${target} installed` : `${target} was in place`} and current${here.removed.length ? `, ${here.removed.join(' and ')} removed` : ''}\n`);
  await print(notes(home, here.previous ?? current, target));

  const fleet = options.here ? { hosts: [], coordinator: null, note: null } : await readFleet({ cwd, hostname, complain });
  if (fleet.failed) return 1;
  if (fleet.note) await print(`${fleet.note}\n`);
  const results = await updateFleet({
    hosts: fleet.hosts, version: target, home, env, start: more.start,
    onMachine: (r) => print(r.ok ? `${r.name}: ${target} installed and current\n${r.line ? `  .runline/fleet.yaml says another path for runline there. Write: runline: ${r.line}\n` : ''}` : `${r.name}: failed: ${r.error}\n`),
  });
  const failed = results.find((r) => !r.ok);
  const sshHosts = fleet.hosts.filter((h) => !h.local && h.ssh);
  if (failed) {
    const left = sshHosts.slice(results.length).map((h) => h.name);
    await complain(`Stopped at ${failed.name}.${left.length ? ` Not touched: ${left.join(', ')}.` : ''} Run runline update again when it is fixed.\n`);
  }
  await print(restarts(fleet, results.filter((r) => r.ok).map((r) => r.name)));
  return failed ? 1 : 0;
}

const said = async (printing) => {
  await printing;
  return 0;
};
const fail = async (complain, message) => {
  await complain(`${message}\n`);
  return 1;
};

const readLatest = (home) => {
  try {
    return JSON.parse(readFileSync(join(home, '.runline', 'update.json'), 'utf8')).latest ?? null;
  } catch {
    return null;
  }
};

/** What changed, in the words of CHANGELOG.md of the newer of the two versions, which is in place. */
function notes(home, from, to) {
  if (compare(from, to) === 0) return '';
  let log = null;
  for (const version of compare(from, to) > 0 ? [from, to] : [to]) {
    try {
      log = readFileSync(join(layout(home).versions, version, 'CHANGELOG.md'), 'utf8');
      break;
    } catch {
      // the next one
    }
  }
  if (log === null) return `No CHANGELOG.md to say what changed.\n`;
  const found = between(log, from, to);
  const title = compare(to, from) < 0 ? `Going back from ${from} to ${to}. What you leave behind:` : `What changed, ${from} to ${to}:`;
  return found.length ? `\n${title}\n\n${found.map((s) => s.text).join('\n\n')}\n\n` : `\n${title} no section in CHANGELOG.md.\n\n`;
}

/** The machines of .runline/fleet.yaml here (or the old hosts file); none when there is no file. */
async function readFleet({ cwd, hostname, complain }) {
  let loaded;
  try {
    loaded = await loadHosts({ root: resolve(cwd), hostname });
  } catch (error) {
    await complain(`${error.message}\nNothing was installed on another machine.\n`);
    return { failed: true };
  }
  if (loaded.problems) {
    await complain(`${loaded.problems}\nNothing was installed on another machine.\n`);
    return { failed: true };
  }
  if (!loaded.file) return { hosts: loaded.hosts, coordinator: null, note: 'No .runline/fleet.yaml here: this machine only.' };
  return { hosts: loaded.hosts, coordinator: loaded.fleet?.coordinator ?? null, note: null };
}

/** A switch changes files, not a process that runs. The coordinator last. */
function restarts({ hosts, coordinator }, updated) {
  const everywhere = hosts.filter((h) => h.local || updated.includes(h.name)).map((h) => h.name);
  const others = everywhere.filter((name) => name !== coordinator);
  const steps = [
    'Restart what runs, to run the new version:',
    '  runline and runline work local, where you started them',
    ...(others.length ? [`  runline work machine, on ${others.join(', ')}`] : []),
    ...(coordinator && everywhere.includes(coordinator) ? [`  runline work coordinator, on ${coordinator}, last: an older coordinator waits for machines of a newer protocol, nothing is lost`] : []),
  ];
  return `\n${steps.join('\n')}\n`;
}
