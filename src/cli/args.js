import { parseArgs } from 'node:util';

export const HELP = `runline: see where your coding agents are.

  runline              read this folder and open the timeline
    --demo             invented data
    --port <number>    1024 to 65535, or 0 for any (by default 4180, or any when taken)
    --no-open          print the address, do not open a browser
    --json             print the state once and leave
    --read-only        no answer from the page, nothing written
    --projects <file>  the projects to read (by default runline.projects.json here)
    --help, --version

It reads, and answers on this machine only. It writes one file,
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
      projects: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
      version: { type: 'boolean', default: false },
    },
  });
  const { 'no-open': closed, 'read-only': readOnly, port, ...flags } = values;
  return { ...flags, open: !closed, port: port === undefined ? null : readPort(port), readOnly, projects: flags.projects ?? null };
}

function readPort(text) {
  const port = /^\d{1,5}$/.test(text) ? Number(text) : -1;
  if (port !== 0 && (port < 1024 || port > 65535)) throw new Error(`--port takes 0, or 1024 to 65535, not ${text}`);
  return port;
}
