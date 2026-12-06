import { parseArgs } from 'node:util';
import { PLANS } from '../adapters/index.js';

export const HELP = `runline: see where your coding agents are.

  runline              read this folder and open the timeline
    --demo             invented data
    --port <number>    1024 to 65535, or 0 for any (by default 4180, or any when taken)
    --no-open          print the address, do not open a browser
    --json             print the state once and leave
    --read-only        no answer from the page, nothing written
    --hosts <file>     the machines to show (by default runline.hosts.json here, if any)
    --root <folder>    read this folder instead of the current one
    --json --metrics   print what a hub reads of this machine: its load and its sources
    --projects <file>  the projects to read (by default runline.projects.json here)
    --plans <method>   pstack (by default), superpowers or all: whose plan files to read
    --read-timeout <s> how long a source may take to answer, 20 by default; its first read has 6 times as long
    --help, --version

  runline work         run the tasks of a project on your machines: runline work --help
  runline update       install the last tested commit here and on your machines now: runline update --help
                       (runline upgrade is the same; --check only looks, --to <commit> goes back)

It follows runline's stable branch (main once its tests pass): every 5 minutes it asks for its head, and an install
under ~/.runline takes it by itself (RUNLINE_UPDATE_CHECK=off turns that off). It reads, and answers on this machine only. It writes one file,
runline.answers.md next to runline.needs.md, only when you press Apply.
`;

/** Throws with a message for the user. */
export function readArgs(args) {
  const { values } = parseArgs({
    args,
    options: {
      demo: { type: 'boolean', default: false },
      json: { type: 'boolean', default: false },
      'no-open': { type: 'boolean', default: false },
      'read-only': { type: 'boolean', default: false },
      port: { type: 'string' },
      hosts: { type: 'string' },
      root: { type: 'string' },
      metrics: { type: 'boolean', default: false },
      projects: { type: 'string' },
      plans: { type: 'string' },
      'read-timeout': { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
      version: { type: 'boolean', default: false },
    },
  });
  const { 'no-open': closed, 'read-only': readOnly, 'read-timeout': timeout, port, hosts = null, root = null, projects = null, plans = 'pstack', ...flags } = values;
  if (flags.metrics && !flags.json) throw new Error('--metrics goes with --json');
  for (const [name, value] of [['--hosts', hosts], ['--root', root], ['--projects', projects]]) if (value === '') throw new Error(`${name} needs a path`);
  if (!PLANS.includes(plans)) throw new Error(`--plans takes ${PLANS.join(', ')}, not ${plans || 'nothing'}`);
  return { ...flags, plans, open: !closed, port: port === undefined ? null : readPort(port), readOnly, hosts, root, projects, timeoutMs: timeout === undefined ? null : readSeconds(timeout) };
}

function readSeconds(text) {
  const seconds = /^\d{1,4}$/.test(text) ? Number(text) : 0;
  if (seconds < 1 || seconds > 3600) throw new Error(`--read-timeout takes seconds, 1 to 3600, not ${text || 'nothing'}`);
  return seconds * 1000;
}

function readPort(text) {
  const port = /^\d{1,5}$/.test(text) ? Number(text) : -1;
  if (port !== 0 && (port < 1024 || port > 65535)) throw new Error(`--port takes 0, or 1024 to 65535, not ${text}`);
  return port;
}
