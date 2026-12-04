// `runline work local` (part S): the coordinator and the machine that fleet.yaml marks `local` in
// one process. The machine reaches the coordinator by calling the handler `runline work sync` runs,
// in this process, with no ssh. It refuses a fleet whose coordinator is not the local machine.

/**
 * Gives the exit code when stopped (SIGINT), 1 when refused. 7.1.
 * @param {string[]} args   `--root <folder>`, `--project <folder>` repeated
 * @param {{ print: (text: string) => void, complain: (text: string) => void, cwd: string, hostname?: string }} io
 * @returns {Promise<number>}
 */
export async function runLocal(args, io) {
  throw new Error(`not built: 7.1 (runline work local ${args.length} words in ${io?.cwd})`);
}
