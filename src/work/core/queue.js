// The queue (part A): items from the open tasks of the changes a project lists, the tasks that
// wait for a person, the order between items, and the folders each owns.
// Pure: a snapshot of the project in, a Queue out. Built by tasks 2.1 to 2.4.

import { itemId } from './types.js';

/** @typedef {import('./types.js').Task} Task */
/** @typedef {import('./types.js').Item} Item */
/** @typedef {import('./types.js').ItemId} ItemId */
/** @typedef {import('./types.js').Queue} Queue */

/**
 * What the queue is built from, read by src/work/project.js from the integration branch.
 * `tasks`: by listed change, the text of its tasks.md, or null when the change is archived or
 * has no tasks.md. `active`: items with a live attempt or a finished one waiting to merge, so
 * their folders are busy.
 * @typedef {object} QueueInput
 * @property {object} work   the value readWork gives (src/work/core/work-file.js)
 * @property {Record<string, string | null>} tasks
 * @property {ItemId[]} active
 */

const CHECKBOX = /^\s*(?:[-*+]|\d+[.)])\s+\[(.)\]\s*(\S.*)$/;
const NUMBERED = /^(\d+(?:\.\d+){0,2})\.?\s+(\S.*)$/;
const TASK = /^(?:0|[1-9][0-9]{0,2})(?:\.(?:0|[1-9][0-9]{0,2})){0,2}$/;

/**
 * The tasks of one tasks.md, with their group and heading. 2.1.
 * @param {string} text
 * @param {string} change
 * @returns {Task[]}
 */
export function readTasks(text, change) {
  const found = new Map();
  let heading = '';
  for (const line of String(text).split(/\r?\n/)) {
    const head = line.match(/^##\s+(\S.*?)\s*$/);
    if (head) {
      heading = head[1];
      continue;
    }
    const [, tick, rest] = line.match(CHECKBOX) ?? [];
    const [, task, title] = rest?.match(NUMBERED) ?? [];
    if (!task || !TASK.test(task) || found.has(task)) continue;
    found.set(task, { change, task, group: task.split('.')[0], title: title.trim(), heading, done: /x/i.test(tick) });
  }
  return [...found.values()];
}

/**
 * Why a task waits for a person, or null: a heading ending "(a person)", a person of `people`
 * who acts, a block the project marks. Reuses `waitsFor` of src/core/eta.js where it fits. 2.2.
 * @param {Task} task
 * @param {string[]} people
 * @returns {string | null}
 */
export function personReason(task, people) {
  if (/\(a person\)\s*$/i.test(task.heading)) return `its group is for a person: "${task.heading.trim()}"`;
  const blocked = task.title.match(/[[(]blocked:\s*([^\])]*\S)\s*[\])]/i);
  if (blocked) return `blocked: ${blocked[1]}`;
  const named = people.find((name) => name && new RegExp(`(^|[^\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'iu').test(task.title));
  return named ? `names ${named}` : null;
}

/**
 * The queue of one project. Same input, same output; the input is not changed. 2.1 to 2.4.
 * @param {QueueInput} input
 * @returns {Queue}
 */
export function buildQueue({ work, tasks, active = [] }) {
  const { project } = work;
  const lines = work.run.map(({ change, waits }) => ({
    change, waits, open: readTasks(tasks[change] ?? '', change).filter((t) => !t.done).sort(byNumber),
  }));
  const isOpen = new Set(lines.flatMap(({ change, open }) => open.map((t) => `${change} ${t.task}`)));

  const items = [];
  const persons = [];
  for (const { change, waits, open } of lines) {
    const chains = new Map(); // the line of work a task is in -> the open task before it
    for (const task of open) {
      const chain = chainOf(work.owners[change], task);
      const before = chains.get(chain);
      chains.set(chain, task);
      const reason = personReason(task, work.people);
      if (reason) {
        persons.push({ change, task: task.task, title: task.title, reason });
        continue;
      }
      const needs = waits.find((w) => w.task === task.task)?.after;
      items.push({
        id: itemId(project, change, task.task), project, change, task: task.task, group: task.group, title: task.title,
        folders: [], numbered: [], rank: items.length,
        wait: before ? { kind: 'order', after: itemId(project, change, before.task) }
          : needs && isOpen.has(`${needs.change} ${needs.task}`) ? { kind: 'depends', after: itemId(project, needs.change, needs.task) } : null,
      });
    }
  }
  return { project, items, persons, refused: [] };
}

const numbers = (task) => task.split('.').map(Number);
function byNumber(a, b) {
  const [x, y] = [numbers(a.task), numbers(b.task)];
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) if ((x[i] ?? -1) !== (y[i] ?? -1)) return (x[i] ?? -1) - (y[i] ?? -1);
  return 0;
}

/** The groups a change lists in `owners` are independent lines of work; any other task is on the one line of its change. */
function chainOf(owners, task) {
  if (!owners) return '';
  const keys = Object.keys(owners);
  const two = task.task.split('.').slice(0, 2).join('.');
  return keys.includes(two) ? two : keys.includes(task.group) ? task.group : '';
}

/**
 * The first folder two lists of owned folders share, or null. A folder holds what is below it:
 * `packages/db` and `packages/db/migrations` overlap. Used by placement within one tick. 2.4.
 * @param {string[]} a
 * @param {string[]} b
 * @returns {string | null}
 */
export function foldersOverlap(a, b) {
  throw new Error('not built: 2.4');
}
