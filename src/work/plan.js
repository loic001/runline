// `runline work plan "<goal>" [--change <name>] [--agent <name>] [--root <folder>]` (part R):
// one `plan` attempt on this machine in a temporary worktree of the integration head, the change
// folder copied back and nothing else, checked, printed. It never edits work.yaml, never commits.

/**
 * Gives the exit code: 0 when the change passed every check, 1 otherwise (the change kept), 2 for
 * a wrong command line. 6.1, 6.2.
 * @param {string[]} args
 * @param {{ print: (text: string) => void, complain: (text: string) => void, cwd: string, hostname?: string }} io
 * @returns {Promise<number>}
 */
export async function runPlan(args, io) {
  throw new Error(`not built: 6.1 (runline work plan ${args.length} words in ${io?.cwd})`);
}
