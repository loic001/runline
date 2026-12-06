// `runline update` (or `upgrade`): install the latest version here, then on every machine of the fleet.

import { homedir, hostname as hostnameOf } from 'node:os';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { loadHosts } from '../hosts/config.js';
import { currentRevision, refresh, sourceOf } from './check.js';
import { updateFleet } from './fleet.js';
import { install } from './install.js';
import { isRevision, short } from './version.js';
import { noticeLine } from './watch.js';

export const UPDATE_HELP = `runline update: install the head of stable (the last commit of main that passed its tests), here and on every machine of the fleet.

  runline update            check, install here, then on each machine of .runline/fleet.yaml
    --check                 check now, say whether main moved, install nothing
    --to <commit>           install that commit of main instead (40 hex digits): the way back
    --here                  this machine only
    --help

runline upgrade is the same command. The coordinator and the machines of a fleet install a new
head of stable by themselves within 5 minutes and restart into it; this command does it now.
RUNLINE_UPDATE_CHECK=off turns all of that off; this command still checks when you run it.
`;

/** Throws with words for the person. */
export function readUpdateArgs(args) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { check: { type: 'boolean', default: false }, here: { type: 'boolean', default: false }, to: { type: 'string' }, help: { type: 'boolean', short: 'h', default: false } } });
  if (positionals.length) throw new Error(`runline update takes no ${positionals[0].slice(0, 40)}`);
  const to = values.to === undefined ? null : values.to.trim().toLowerCase();
  if (to !== null && !isRevision(to)) throw new Error(`--to takes a commit of 40 hex digits, not ${values.to.slice(0, 40) || 'nothing'}`);
  if (values.check && to) throw new Error('--check installs nothing, so --to has nothing to do with it');
  if (values.check && values.here) throw new Error('--check installs nothing, so --here has nothing to do with it');
  return { check: values.check, here: values.here, help: values.help, to };
}

/** Gives the exit code: 0, 1 when a machine failed, 2 for options. Everything is injected, so tests choose it. */
export async function updateMain(args, { print, complain, cwd = process.cwd(), hostname = hostnameOf(), home = homedir(), env = process.env, now = Date.now, current = currentRevision(), ...more }) {
  let options;
  try {
    options = readUpdateArgs(args);
  } catch (error) {
    await complain(`${error.message}\nTry runline update --help\n`);
    return 2;
  }
  if (options.help) return said(print(UPDATE_HELP));
  const source = sourceOf(env);

  // This command is the check the person asked for: the time and the switch do not apply.
  const checked = await refresh({ home, env, now, current, source, force: true, git: more.git });
  if (options.check) {
    if (checked.error) return fail(complain, checked.error);
    return said(print(checked.notice ? `${noticeLine(checked.notice)}\n` : current ? 'up to date\n' : `main is at ${short(checked.latest)}; this runline is a clone you work in, it does not update itself\n`));
  }
  if (!options.to && checked.error) return fail(complain, checked.error);
  const target = options.to ?? checked.latest;

  const here = await install({ home, source, revision: target, git: more.git }).catch((error) => ({ error }));
  if (here.error) return fail(complain, `here: ${here.error.message}`);
  await print(`here: ${here.name} ${here.fetched ? 'installed' : 'was in place'} and current${here.previous && here.previous !== here.name ? ` (was ${here.previous})` : ''}${here.removed.length ? `, ${here.removed.join(' and ')} removed` : ''}\n`);

  const fleet = options.here ? { hosts: [], coordinator: null, note: null } : await readFleet({ cwd, hostname, complain });
  if (fleet.failed) return 1;
  if (fleet.note) await print(`${fleet.note}\n`);
  const results = await updateFleet({
    hosts: fleet.hosts, version: here.name, home, env, start: more.start,
    onMachine: (r) => print(r.ok ? `${r.name}: ${here.name} installed and current\n${r.line ? `  .runline/fleet.yaml says another path for runline there. Write: runline: ${r.line}\n` : ''}` : `${r.name}: failed: ${r.error}\n`),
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

/** A switch changes files. What runs from ~/.runline follows by itself; the rest is said. */
function restarts({ hosts, coordinator }, updated) {
  const everywhere = hosts.filter((h) => h.local || updated.includes(h.name)).map((h) => h.name);
  const steps = [
    'What runs follows:',
    `  runline work coordinator and runline work machine started from ~/.runline restart into it by themselves within 5 minutes${everywhere.length > 1 ? ` (${everywhere.join(', ')})` : ''}, a machine once its attempts end`,
    '  restart by hand: runline (the page), runline work local, and anything started from another path than ~/.runline',
    ...(coordinator && everywhere.includes(coordinator) ? [`  by hand, the coordinator on ${coordinator} last: an older coordinator waits for machines of a newer protocol, nothing is lost`] : []),
  ];
  return `\n${steps.join('\n')}\n`;
}
