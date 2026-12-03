// A transport that calls the coordinator's sync handler in this process, as the forced command
// would: the machine name comes from the "key", never from the line. `cut()` makes the machine
// silent, as a sleeping laptop.

/**
 * @param {string} machine
 * @param {(machine: string, line: string) => string | Promise<string>} handler  as sync.js handleSync, state and now bound
 */
export function fakeTransport(machine, handler) {
  const sent = [];
  let silent = false;
  return {
    sent,
    cut: () => {
      silent = true;
    },
    mend: () => {
      silent = false;
    },
    async exchange(line) {
      if (silent) throw new Error(`ssh: connect to host ${machine}: Operation timed out`);
      sent.push(line);
      return handler(machine, line);
    },
  };
}
