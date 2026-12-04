// What a command does about versions: nothing, read the cache, or read it and refresh it in the
// background. A one-shot command never waits for the network, and a hub's reading never asks.

import { currentVersion, readNotice, refresh } from './check.js';

// A machine of the fleet gets its version from the coordinator: it never asks the source itself.
const LONG = ['coordinator', 'local'];
const QUIET = ['--help', '-h', '--version', '--demo'];

/** 'none' | 'read' | 'refresh' */
export function modeOf(args) {
  const [first, second] = args;
  if (first === 'update' || first === 'upgrade' || args.some((a) => QUIET.includes(a))) return 'none';
  if (first === 'work') {
    if (!second || second.startsWith('-') || second === 'sync') return 'none';
    return LONG.includes(second) ? 'refresh' : 'read';
  }
  if (args.includes('--json')) return args.includes('--metrics') ? 'none' : 'read';
  return 'refresh';
}

/** The one line of the terminal. */
export const noticeLine = ({ current, latest }) => `runline ${latest} is out (this is ${current}). runline update`;

/**
 * `notice()` is `{ current, latest }` or null. `begin()` starts the background check of a long-running
 * command; it says, once, what a failed check said and a version that came out meanwhile, through `say`.
 * `done` settles when that check ends, and never rejects.
 */
export function watch(args, { home, env = process.env, now = Date.now, current = currentVersion(), say = () => {}, ...more }) {
  const mode = modeOf(args);
  let notice = mode === 'none' ? null : readNotice({ home, env, current });
  let done = Promise.resolve();
  let started = false;
  return {
    mode,
    notice: () => notice,
    done: () => done,
    begin() {
      if (mode !== 'refresh' || started) return;
      started = true;
      done = refresh({ home, env, now, current, ...more }).then(({ notice: found, error }) => {
        const news = found && found.latest !== notice?.latest;
        notice = found;
        if (error) return say(`${error}\n`);
        if (news) return say(`${noticeLine(found)}\n`);
      }).catch(() => {});
    },
  };
}
