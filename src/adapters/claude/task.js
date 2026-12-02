// The OpenSpec task an agent was given, from the words it was asked. Lane runners
// write `Task 2.3 of buyer-trust-score`; the estimates measure from its first sign.

const TASK = /\bTask (\d+(?:\.\d+){0,5}) of ([A-Za-z0-9][\w-]{0,80})(?![\w-])/;

/** The id of the task in the openspec adapter, or null. */
export function taskOf(asked) {
  const found = typeof asked === 'string' ? asked.match(TASK) : null;
  return found ? `openspec:${found[2]}:${found[1]}` : null;
}
