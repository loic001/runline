// Reading one project for the coordinator (part A): its work file and the tasks.md of its
// listed changes, from the integration branch of its repository, and the files of its numbered
// folders. Reads git only; writes nothing. The pure part is src/work/core/queue.js.

import { git } from './git.js';
import { readWork, WORK_FILE } from './core/work-file.js';
import { MAX_RULES } from './core/protocol.js';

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
 * @property {string} [ref]         what was read: `origin/<integration>`, or, for `here`, `refs/heads/<integration>` or `HEAD`
 */

/**
 * Fetches, then reads `origin/<integration>`. A refused work file gives work null and its
 * problems: that project stops, the others go on. 2.1.
 * `here` (runline work plan, which only reads): a folder with no remote is not fetched, and when
 * `origin/<integration>` is not there the local integration branch is read, else the current
 * branch; `remote` is then the folder itself, which holds those commits.
 * @param {string} folder
 * @param {{ git?: typeof import('./git.js').git, here?: boolean }} [deps]
 * @returns {Promise<ProjectSnapshot>}
 */
export async function readProject(folder, deps = {}) {
  const run = deps.git ?? git;
  const here = deps.here === true;
  const stopped = (message, remote = '', problems = []) => ({
    folder, remote, integrationHead: null, work: null, tasks: {}, numberedFiles: {}, rules: '',
    problems: problems.length ? problems : [{ file: WORK_FILE, line: 0, key: null, message }],
  });
  const show = async (ref, path) => {
    const got = await run(folder, ['show', `${ref}:${path}`]);
    return got.code === 0 ? got.out : null;
  };

  const origin = await run(folder, ['remote', 'get-url', 'origin']);
  const remote = origin.out.trim();
  if (!here || origin.code === 0) {
    const fetched = await run(folder, ['fetch', '--quiet', '--prune', 'origin']);
    if (fetched.code !== 0) return stopped(`git fetch failed: ${fetched.err.trim() || `exit ${fetched.code}`}`, remote);
  }

  // The integration branch is named by the work file, so the file is first read where the
  // remote starts (its default branch), then again on the branch it names.
  let first = null;
  for (const ref of ['origin/HEAD', 'HEAD']) {
    first = await show(ref, WORK_FILE);
    if (first !== null) break;
  }
  if (first === null) return stopped(`${WORK_FILE} not found on the remote's default branch`, remote);
  const named = readWork(first);
  const integration = named.work?.integration ?? /^integration:\s*(\S+)/m.exec(first)?.[1];
  if (!integration) return stopped(`${WORK_FILE} names no integration branch`, remote, named.problems);
  let ref = null;
  let head;
  for (const one of here ? [`origin/${integration}`, `refs/heads/${integration}`, 'HEAD'] : [`origin/${integration}`]) {
    head = await run(folder, ['rev-parse', '--verify', '--quiet', `${one}^{commit}`]);
    if (head.code === 0) {
      ref = one;
      break;
    }
  }
  if (!ref) return stopped(`the integration branch ${integration} is not on the remote`, remote);

  const text = await show(ref, WORK_FILE);
  if (text === null) return stopped(`${WORK_FILE} not found on ${integration}`, remote);
  const { work, problems } = readWork(text);
  const integrationHead = head.out.trim();
  if (!work) return { ...stopped('', remote, problems), integrationHead };

  const tasks = {};
  for (const { change } of work.run) tasks[change] = await show(ref, `openspec/changes/${change}/tasks.md`);

  const numberedFiles = {};
  for (const [resource, { folder: where }] of Object.entries(work.numbered)) {
    const listed = await run(folder, ['ls-tree', '--name-only', ref, `${where.replace(/\/$/, '')}/`]);
    numberedFiles[resource] = listed.code === 0 ? listed.out.split('\n').filter(Boolean).map((path) => path.split('/').at(-1)) : [];
  }

  let rules = '';
  if (work.agents.rules) {
    const read = await show(ref, work.agents.rules);
    if (read === null) return { ...stopped('', remote, [{ file: WORK_FILE, line: 0, key: 'agents.rules', message: `${work.agents.rules} is not on ${integration}: agents would run without the rules` }]), integrationHead };
    if (read.length > MAX_RULES) {
      return { ...stopped('', remote, [{ file: WORK_FILE, line: 0, key: 'agents.rules', message: `${work.agents.rules} holds ${read.length} characters, ${MAX_RULES} at most: an order carries the rules to the machine, and a machine refuses a larger one` }]), integrationHead };
    }
    rules = read;
  }
  return { folder, remote: ref.startsWith('origin/') ? remote : folder, integrationHead, work, problems: [], tasks, numberedFiles, rules, ref };
}
