// `runline work ctl <verb> [--item|--machine|--project|--stage|--commit ...]` (part D, task 5.3).
// Appends a Request to the state, then waits until the coordinator applied or refused it, and
// prints the result. Only the coordinator applies requests, in seq order, so two sessions at once
// are applied one after the other and each sees the other's in `log`.

import { join } from 'node:path';
import { REQUEST_KEEP_MS, parseAttemptId } from './core/types.js';
import { VERBS, decide, parseRequest } from './core/ctl-rules.js';
import { printable } from './core/secret.js';
import { WORK_SHAPES } from './core/work-file.js';
import { WAKE_FILE, ringAt } from './wake.js';

const PERSON = new RegExp(WORK_SHAPES.person, 'u');

/** The one way ctl's words reach a terminal: each line, with every control character as `?`. */
const terminal = (text) => String(text).split('\n').map(printable).join('\n');
const WAIT_MS = 30_000;
const POLL_MS = 250;

/** The `--as` words of a command line: their values, and the other words. */
function splitAs(argv) {
  const names = [];
  const rest = [];
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--as') names.push(argv[++i]);
    else if (argv[i].startsWith('--as=')) names.push(argv[i].slice(5));
    else rest.push(argv[i]);
  }
  return { names, rest };
}

/**
 * Who asked, and the words of the request. A person is named only by the forced command of their
 * key on the coordinator, `command="runline work ctl --as maya"`: sshd then gives what the person
 * asked in SSH_ORIGINAL_COMMAND, and the request is read from there, never with an `--as` of its
 * own. RUNLINE_ATTEMPT always makes an attempt, which never acts. Anyone else is the session, by
 * its user name, which never stands for a person. An `--as` that does not parse, given twice, or
 * given outside a forced command, is refused.
 * @param {string[]} argv
 * @param {Record<string, string | undefined>} env
 * @returns {{ ok: true, caller: import('./core/types.js').Caller, words: string[] } | { ok: false, why: string }}
 */
export function callerOf(argv, env) {
  const { names, rest } = splitAs(argv);
  if (env.RUNLINE_ATTEMPT) return { ok: true, caller: { kind: 'attempt', attempt: env.RUNLINE_ATTEMPT }, words: rest };
  if (!names.length) return { ok: true, caller: { kind: 'session', name: env.USER || env.LOGNAME || 'unknown' }, words: rest };
  if (names.length > 1) return { ok: false, why: '--as is given twice: a key names one person' };
  const [name] = names;
  if (name === undefined || !PERSON.test(name)) return { ok: false, why: '--as takes a name of people: a letter a to z, then letters, digits, dots, dashes or underscores, 32 at most' };
  if (env.SSH_ORIGINAL_COMMAND === undefined) return { ok: false, why: '--as is written only in the forced command of a person\'s key on the coordinator: a session acts as itself, without --as' };
  // the forced command holds the person and the folder; the asked command holds the request
  let asked = env.SSH_ORIGINAL_COMMAND.trim().split(/\s+/).filter(Boolean);
  if (asked.slice(0, 3).join(' ') === 'runline work ctl') asked = asked.slice(3);
  if (asked.some((word) => word === '--as' || word.startsWith('--as=') || word === '--root' || word.startsWith('--root='))) {
    return { ok: false, why: 'the key names its person and its folder: the asked command gives neither --as nor --root' };
  }
  return { ok: true, caller: { kind: 'person', name }, words: [...rest, ...asked] };
}

/**
 * Appends a request. Gives its seq.
 * @param {import('./core/types.js').State} state
 * @param {{ caller: import('./core/types.js').Caller, verb: string, args: Record<string, string> }} request
 * @param {number} now
 * @returns {number}
 */
export function submit(state, request, now) {
  return state.append('requests', { at: now, caller: request.caller, verb: request.verb, args: request.args, life: { state: 'pending' } });
}

/** What a request sees: the coordinator's view, with the tables ctl itself writes read fresh, so a request sees the one before it. */
function seen(view, state) {
  return {
    ...view,
    controls: state.list('controls'), machines: state.list('machines'), approvals: state.list('approvals'),
    attempts: state.list('attempts'), merges: state.list('merges'), log: state.list('requests'),
    itemStates: state.get('meta', 'items')?.items ?? {},
  };
}

const PAUSE = 'paused:'; // the coordinator reads `paused:<project>` and `paused:*`

function write(state, effect, request, now) {
  if (effect.kind === 'control') {
    const attempts = state.list('attempts', (a) => a.item === effect.control.item);
    state.put('controls', { ...effect.control, afterAttempt: Math.max(0, ...attempts.map((a) => a.n)) });
  } else if (effect.kind === 'machine') {
    const row = state.get('machines', effect.machine);
    if (row) state.put('machines', { ...row, drained: effect.drained });
  } else if (effect.kind === 'placement') {
    const name = `${PAUSE}${effect.project ?? '*'}`;
    if (effect.paused) state.put('meta', { name, paused: true, by: request.caller.name ?? null, at: now });
    else if (effect.project !== null) state.remove('meta', name);
    else for (const row of state.list('meta', (r) => r.name.startsWith(PAUSE))) state.remove('meta', row.name);
  } else if (effect.kind === 'usage') {
    const cleared = state.get('meta', 'usage-cleared')?.accounts ?? {};
    state.put('meta', { name: 'usage-cleared', accounts: { ...cleared, [effect.account]: effect.cleared } });
  } else if (effect.kind === 'approval') {
    const { approval } = effect;
    state.put('approvals', { id: `${approval.project}/${approval.stage}/${approval.commit}/${approval.by}`, ...approval });
  }
}

function verdictOf(request, view) {
  try {
    return decide(request, view);
  } catch (error) {
    const words = /^not built: /.test(error?.message ?? '') ? `${request.verb} is not built yet` : `ctl could not decide this request: ${String(error?.message ?? error).slice(0, 120)}`;
    return { ok: false, rule: words };
  }
}

const AT_THE_KEYBOARD = new Set(['approve', 'refuse', 'repair']);

/**
 * Who a request is applied as. `keyboard`: the person a local run was started as (`runline work
 * local --as maya`); a session of the same unix user then approves, refuses and repairs as that
 * person, said at the keyboard, for a project whose people name them. A fleet coordinator has none.
 * @param {import('./core/types.js').Request} request
 * @param {import('./core/ctl-rules.js').CtlView} view
 * @param {{ person: string, user: string } | null} keyboard
 */
function asApplied(request, view, keyboard) {
  const { caller, verb, args } = request;
  if (!keyboard || caller.kind !== 'session' || caller.name !== keyboard.user || !AT_THE_KEYBOARD.has(verb)) return request;
  if (!view.projects.some((p) => p.project === args.project && p.people.includes(keyboard.person))) return request;
  return { ...request, caller: { kind: 'person', name: keyboard.person, said: 'keyboard' } };
}

/**
 * Called by the coordinator's tick: applies pending requests in seq order through
 * core/ctl-rules.js decide, writes their effects and their life. Run twice, applies each once.
 * @param {import('./core/types.js').State} state
 * @param {(now: number) => import('./core/ctl-rules.js').CtlView} viewAt
 * @param {number} now
 * @param {{ keyboard?: { person: string, user: string } | null }} [local]  `runline work local --as`'s person and unix user
 * @returns {void}
 */
export function applyRequests(state, viewAt, now, { keyboard = null } = {}) {
  for (const pending of state.list('requests', (row) => row.life.state === 'pending')) {
    const view = seen(viewAt(now), state);
    const request = asApplied(pending, view, keyboard);
    const verdict = verdictOf(request, view);
    state.transaction(() => {
      if (verdict.ok) for (const effect of verdict.effects) write(state, effect, request, now);
      const life = verdict.ok ? { state: 'applied', at: now, result: verdict.result } : { state: 'refused', at: now, rule: verdict.rule };
      state.amend('requests', request.seq, { ...request, life });
    });
  }
  state.prune('requests', now - REQUEST_KEEP_MS);
}

const usage = () => `runline work ctl <verb> [--item <id>] [--machine <name>] [--project <name>] [--stage <name>] [--commit <sha>] [--account <label>]

${Object.entries(VERBS).map(([name, verb]) => `  ${name.padEnd(8)}${verb.about}`).join('\n')}

Each call is applied by the coordinator, in order, and logged with who asked.
Exit 0 applied, 1 refused or not answered, 2 not understood.
`;

/** The coordinator's state, beside fleet.yaml. */
async function defaultState(root) {
  const { STATE_FILE, openState } = await import('./state.js');
  return openState(join(root, STATE_FILE));
}

/**
 * Gives the exit code: 0 applied, 1 refused, 2 a request it does not understand.
 * `io` is the cli's, plus what a test gives: `env`, `clock`, `state`, `timeoutMs`.
 */
export async function runCtl(args, io) {
  if (args.includes('--help') || args.includes('-h')) {
    await io.print(usage());
    return 0;
  }
  const env = io.env ?? process.env;
  const who = callerOf(args, env);
  if (!who.ok) {
    await io.complain(`${terminal(who.why)}\nTry runline work ctl --help\n`);
    return 2;
  }
  const { caller } = who;
  const words = [];
  let root = io.cwd;
  for (let i = 0; i < who.words.length; i += 1) {
    if (who.words[i] === '--root') root = who.words[++i] ?? root;
    else words.push(who.words[i]);
  }
  const parsed = parseRequest(words, caller);
  if (!parsed.ok) {
    await io.complain(`${terminal(parsed.why)}\nTry runline work ctl --help\n`);
    return 2;
  }
  const clock = io.clock ?? (await import('./clock.js')).clock;
  const state = io.state ?? (await defaultState(root));
  try {
    const started = clock.now();
    const seq = submit(state, { caller, verb: parsed.verb, args: parsed.args }, started);
    // the loop applies it at its next tick: ring, so that tick is now
    await ringAt(join(root, WAKE_FILE));
    const timeout = io.timeoutMs ?? WAIT_MS;
    const { LOCK_FILE, isHeld } = await import('./lock.js');
    for (let polls = 0; ; polls += 1) {
      const [row] = state.since('requests', seq - 1);
      if (row.life.state === 'applied') {
        await io.print(`${terminal(row.life.result)}\n`);
        return 0;
      }
      if (row.life.state === 'refused') {
        await io.complain(`refused: ${terminal(row.life.rule)}\n`);
        return 1;
      }
      // no coordinator runs: say so after one poll rather than wait for none
      if (polls === 1 && !isHeld(join(root, LOCK_FILE))) {
        await io.complain(`no coordinator runs here: request #${seq} is queued and is applied at the next start of runline work coordinator or runline work local; see runline work ctl log\n`);
        return 1;
      }
      if (clock.now() - started >= timeout) {
        await io.complain(`the coordinator did not answer in ${Math.round(timeout / 1000)} seconds: request #${seq} stays queued and is applied when it runs; see runline work ctl log\n`);
        return 1;
      }
      await clock.sleep(POLL_MS);
    }
  } finally {
    if (!io.state) state.close();
  }
}
