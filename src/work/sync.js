// `runline work sync --machine <name>` (part B, task 3.3): the forced command of a machine's key
// on the coordinator. One Report line in on stdin, one Orders line out on stdout, then exit.
// It decides nothing: it appends the report to the inbox and answers with the last orders the
// coordinator wrote for that machine, so the loop stays the only writer of decisions.
//
// The authorized_keys line it is meant for (docs/work.md will show it):
//   command="runline work sync --machine beta",no-port-forwarding,no-X11-forwarding,no-agent-forwarding,no-pty ssh-ed25519 AAAA... beta

/**
 * The whole exchange, without I/O: the machine name comes from the forced command, never from
 * the line. Gives the line to answer: Orders, or a refusal (core/protocol.js `refusal`).
 * Same report twice: same answer, and the inbox holds both, the loop applying them once.
 * @param {import('./core/types.js').State} state
 * @param {string} machine
 * @param {string} line
 * @param {number} now
 * @returns {string}
 */
export function handleSync(state, machine, line, now) {
  throw new Error('not built: 3.3');
}

/** Reads one line on stdin, writes one on stdout. Gives the exit code. */
export async function runSync(args, io) {
  throw new Error('not built: 3.3');
}
