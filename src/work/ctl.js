// `runline work ctl <verb> [--item|--machine|--project|--stage|--commit ...]` (part D, task 5.3).
// Appends a Request to the state, then waits until the coordinator applied or refused it, and
// prints the result. Only the coordinator applies requests, in seq order, so two sessions at once
// are applied one after the other and each sees the other's in `log`.

import { join } from 'node:path';
import { REQUEST_KEEP_MS, parseAttemptId } from './core/types.js';
import { VERBS, decide, parseRequest } from './core/ctl-rules.js';
import { printable } from './core/secret.js';

const PERSON = /^[A-Za-z][A-Za-z0-9._-]{0,31}$/;
const WAIT_MS = 30_000;
const POLL_MS = 250;

/**
 * Who asked: `--as <name>` from the forced command of a person's key, RUNLINE_ATTEMPT from an
 * attempt's environment (always wins), else the session's user name.
 * @param {string[]} argv
 * @param {Record<string, string | undefined>} env
 * @returns {import('./core/types.js').Caller}
 */
export function callerOf(argv, env) {
  if (env.RUNLINE_ATTEMPT) return { kind: 'attempt', attempt: env.RUNLINE_ATTEMPT };
  const at = argv.findIndex((word) => word === '--as' || word.startsWith('--as='));
  if (at >= 0) {
    const name = argv[at].startsWith('--as=') ? argv[at].slice(5) : argv[at + 1];
    if (name !== undefined && PERSON.test(name)) return { kind: 'person', name };
  }
  return { kind: 'session', name: env.USER || env.LOGNAME || 'unknown' };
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
    const words = /^not built: /.test(error?.message ?? '') ? `${request.verb} is not built yet` : `ctl could not decide this request: ${printable(error?.message ?? error).slice(0, 120)}`;
    return { ok: false, rule: words };
  }
}

/**
 * Called by the coordinator's tick: applies pending requests in seq order through
 * core/ctl-rules.js decide, writes their effects and their life. Run twice, applies each once.
 * @param {import('./core/types.js').State} state
 * @param {(now: number) => import('./core/ctl-rules.js').CtlView} viewAt
 * @param {number} now
 * @returns {void}
 */
export function applyRequests(state, viewAt, now) {
  for (const request of state.list('requests', (row) => row.life.state === 'pending')) {
    const verdict = verdictOf(request, seen(viewAt(now), state));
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
  const caller = callerOf(args, env);
  const words = [];
  let root = io.cwd;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--as') i += 1;
    else if (args[i].startsWith('--as=')) continue;
    else if (args[i] === '--root') root = args[++i] ?? root;
    else words.push(args[i]);
  }
  const parsed = parseRequest(words, caller);
  if (!parsed.ok) {
    await io.complain(`${parsed.why}\nTry runline work ctl --help\n`);
    return 2;
  }
  const clock = io.clock ?? (await import('./clock.js')).clock;
  const state = io.state ?? (await defaultState(root));
  try {
    const started = clock.now();
    const seq = submit(state, { caller, verb: parsed.verb, args: parsed.args }, started);
    const timeout = io.timeoutMs ?? WAIT_MS;
    for (;;) {
      const [row] = state.since('requests', seq - 1);
      if (row.life.state === 'applied') {
        await io.print(`${row.life.result}\n`);
        return 0;
      }
      if (row.life.state === 'refused') {
        await io.complain(`refused: ${row.life.rule}\n`);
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
