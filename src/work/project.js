// Reading one project for the coordinator (part A): its work file and the tasks.md of its
// listed changes, from the integration branch of its repository, and the files of its numbered
// folders. Reads git only; writes nothing. The pure part is src/work/core/queue.js.

/**
 * A project as the coordinator sees it at one tick.
 * @typedef {object} ProjectSnapshot
 * @property {string} folder        the coordinator's clone
 * @property {string} remote        the URL machines clone and push to
 * @property {import('./core/types.js').Sha | null} integrationHead
 * @property {object | null} work   readWork's value; null when refused
 * @property {object[]} problems    readWork's problems
 * @property {Record<string, string | null>} tasks   by listed change, as QueueInput takes
 * @property {Record<string, string[]>} numberedFiles by resource, the file names present
 * @property {string} rules         the text of agents.rules, '' when none
 */

/**
 * Fetches, then reads `origin/<integration>`. A refused work file gives work null and its
 * problems: that project stops, the others go on. 2.1.
 * @param {string} folder
 * @param {{ git?: typeof import('./git.js').git }} [deps]
 * @returns {Promise<ProjectSnapshot>}
 */
export async function readProject(folder, deps = {}) {
  throw new Error('not built: 2.1');
}
