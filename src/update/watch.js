// What a command does about versions: nothing, read the cache, or follow main. A one-shot command never
// waits for the network, and a hub's reading never asks. A command that runs long asks every 5 minutes;
// run from an install under ~/.runline, it installs a new head of main, and the coordinator and the
// machine restart into it (bin/runline.js), the machine once its attempts have ended.

import { EVERY, currentRevision, isOff, readNotice, refresh, sourceOf } from './check.js';
import { install as installHere } from './install.js';

const LONG = ['coordinator', 'machine', 'local'];
/** These restart into a new install by themselves: nobody holds an address to them. */
const RESTART = ['coordinator', 'machine'];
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
export const noticeLine = ({ current, latest }) => `runline ${latest} is on main (this is ${current}). runline update`;

/**
 * `notice()` is `{ current, latest }` or null. `begin()` starts the checks of a long-running command, every
 * `every`; it says through `say` what a failed check said and a commit that came out meanwhile. `ready()`
 * is the install to restart into once one is made, and `signal` is aborted then, for the coordinator and
 * the machine. `done()` settles when the check under way ends, and never rejects. `stop()` ends the checks.
 */
export function watch(args, { home, env = process.env, now = Date.now, current = currentRevision(), say = () => {}, every = EVERY, install = installHere, ...more }) {
  const mode = modeOf(args);
  const restarts = args[0] === 'work' && RESTART.includes(args[1]);
  const wanted = new AbortController();
  let notice = mode === 'none' ? null : readNotice({ home, env, current });
  let ready = null;
  let done = Promise.resolve();
  let timer = null;

  async function check() {
    const { notice: found, latest, error } = await refresh({ home, env, now, current, every, ...more });
    const news = found && found.latest !== notice?.latest;
    notice = found;
    if (error) return say(`${error}\n`);
    // only an install under ~/.runline follows main: a clone someone works in is theirs
    if (!found || !current || isOff(env)) return null;
    const got = await install({ home, source: more.source ?? sourceOf(env), revision: latest, git: more.git });
    ready = got;
    stop();
    if (restarts) {
      say(`runline ${got.name} is on main and installed: ${args[1]} restarts into it${args[1] === 'machine' ? ' once its attempts end' : ''}\n`);
      wanted.abort();
    } else if (news) say(`runline ${got.name} is on main and installed: restart to run it\n`);
    return null;
  }

  function stop() {
    clearInterval(timer);
    timer = null;
  }

  return {
    mode,
    notice: () => notice,
    ready: () => ready,
    signal: wanted.signal,
    done: () => done,
    stop,
    begin() {
      if (mode !== 'refresh' || timer) return;
      const tick = () => {
        done = done.then(() => (ready ? null : check())).catch((error) => say(`the update failed: ${String(error?.message ?? error).slice(0, 200)}\n`));
      };
      tick();
      timer = setInterval(tick, every);
      timer.unref?.();
    },
  };
}
