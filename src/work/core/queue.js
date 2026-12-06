// The queue (part A): items from the open tasks of the changes a project lists, the tasks that
// wait for a person, the order between items, and the folders each owns.
// Pure: a snapshot of the project in, a Queue out. Built by tasks 2.1 to 2.4.

import { itemId, parseItemId } from './types.js';
import { agentsOf, sameFolder } from './work-file.js';
import { RUNNERS } from './runners.js';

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

const TAG = /\s*\[\s*(?:agent:\s*([^\][,\s]+)|check:\s*([^\][]*[^\][\s])|(research))\s*\]\s*$/i;

/**
 * The tags at the end of a heading or a task line (`[agent: <name>]`, `[check: <name>, ...]`,
 * `[research]`), read from the end, and the words before them. Anything else in brackets is words.
 * @param {string} words
 * @returns {{ text: string, tags: import('./types.js').TaskTags }}
 */
function tagsOf(words) {
  const tags = { agent: null, checks: [], research: false };
  let text = words;
  for (let got = TAG.exec(text); got; got = TAG.exec(text)) {
    if (got[1] && tags.agent === null) tags.agent = got[1];
    if (got[2]) tags.checks.unshift(...got[2].split(',').map((name) => name.trim()).filter(Boolean));
    if (got[3]) tags.research = true;
    text = text.slice(0, got.index);
  }
  return { text: text.trim(), tags };
}

/**
 * The tasks of one tasks.md, with their group, heading, line and tags. A task's agent is its own
 * tag over its heading's; its checks are both, the heading's first; it is research when either says so. 2.1.
 * @param {string} text
 * @param {string} change
 * @returns {Task[]}
 */
export function readTasks(text, change) {
  const found = new Map();
  let heading = { text: '', tags: tagsOf('').tags };
  String(text).split(/\r?\n/).forEach((line, i) => {
    const head = line.match(/^##\s+(\S.*?)\s*$/);
    if (head) {
      heading = tagsOf(head[1]);
      return;
    }
    const [, tick, rest] = line.match(CHECKBOX) ?? [];
    const [, task, title] = rest?.match(NUMBERED) ?? [];
    if (!task || !TASK.test(task) || found.has(task)) return;
    const own = tagsOf(title);
    const tags = {
      agent: own.tags.agent ?? heading.tags.agent,
      checks: [...new Set([...heading.tags.checks, ...own.tags.checks])],
      research: own.tags.research || heading.tags.research,
    };
    found.set(task, { change, task, group: task.split('.')[0], title: own.text, heading: heading.text, done: /x/i.test(tick), line: i + 1, tags });
  });
  return [...found.values()];
}

/**
 * Why a task's tags make it wait for a person, or null: an agent or a check work.yaml does not
 * declare, or research on an agent that runs no model.
 * @param {Task} task
 * @param {import('./types.js').AgentPlan} plan
 * @returns {string | null}
 */
function tagReason(task, plan) {
  const where = `openspec/changes/${task.change}/tasks.md:${task.line}`;
  const { agent, checks, research } = task.tags ?? { agent: null, checks: [], research: false };
  if (agent !== null && !Object.hasOwn(plan.use, agent)) return `names the agent ${agent}, which agents.use does not declare: ${where}`;
  const unknown = checks.find((name) => !Object.hasOwn(plan.named, name));
  if (unknown !== undefined) return `names the check ${unknown}, which tests.named does not declare: ${where}`;
  const runner = plan.use[agent ?? plan.default]?.runner;
  if (research && runner && !RUNNERS[runner].model) return `is research on ${agent ?? plan.default}, a ${runner} agent: a ${runner} cannot answer in words: ${where}`;
  return null;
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
  const foldersOf = (change, task) => work.owners[change]?.[ownerKey(work.owners[change], task)] ?? [];
  const busy = active.flatMap((id) => {
    const at = parseItemId(id);
    return at ? [{ id, folders: foldersOf(at.change, at.task) }] : [];
  });

  const plan = agentsOf(work);
  const items = [];
  const persons = [];
  const refused = [];
  const warned = [];
  const after = new Map(); // an open task -> the open tasks that wait on it, by the order of its line or a wait
  const follows = (first, then) => after.set(first, [...(after.get(first) ?? []), then]);
  for (const { change, waits, open } of lines) {
    const owned = work.owners[change];
    const bare = owned ? [...new Set(open.filter((t) => ownerKey(owned, t.task) === null).map((t) => t.group))] : [];
    // A group without owner never stops its change (2026-12-06: refusing it stalled a change for a day, unseen):
    // the change runs as one line, as a change owners does not name, and the warning says so.
    if (bare.length) {
      const names = bare.length === 1 ? `group ${bare[0]} has` : `groups ${bare.slice(0, -1).join(', ')} and ${bare.at(-1)} have`;
      warned.push({ change, reason: `${names} no owner in owners.${change}: the change runs as one line` });
    }
    const owners = bare.length ? null : owned;
    const chains = new Map(); // the line of work a task is in -> the open task before it
    for (const task of open) {
      const key = `${change} ${task.task}`;
      for (const w of waits.filter((one) => one.task === task.task)) follows(`${w.after.change} ${w.after.task}`, key);
      // A task for a person is stepped over: the tasks after it in its line do not wait for it (2026-12-06). A task
      // that needs what the person does says so with a wait in work.yaml or its own block.
      const reason = personReason(task, work.people);
      if (reason) {
        persons.push({ change, task: task.task, title: task.title, reason });
        continue;
      }
      const tagged = tagReason(task, plan);
      if (tagged) {
        persons.push({ change, task: task.task, title: task.title, reason: tagged, line: task.line });
        continue;
      }
      const chain = owners ? ownerKey(owners, task.task) : '';
      const before = chains.get(chain);
      chains.set(chain, task);
      if (before) follows(`${change} ${before.task}`, key);
      const id = itemId(project, change, task.task);
      const folders = foldersOf(change, task.task);
      // of the tasks it waits for, the first still open
      const needs = waits.filter((w) => w.task === task.task).map((w) => w.after).find((after) => isOpen.has(`${after.change} ${after.task}`));
      const other = busy.find((b) => b.id !== id && foldersOverlap(folders, b.folders));
      items.push({
        id, project, change, task: task.task, group: task.group, title: task.title, folders,
        numbered: Object.keys(work.numbered).filter((name) => folders.some((f) => holds(sameFolder(f), sameFolder(work.numbered[name].folder)))),
        rank: items.length, behind: 0,
        agent: task.tags.agent ?? plan.default, checks: [...task.tags.checks], research: task.tags.research,
        wait: before ? { kind: 'order', after: itemId(project, change, before.task) }
          : needs ? { kind: 'depends', after: itemId(project, needs.change, needs.task) }
            : other ? { kind: 'owner', busy: other.id, folder: foldersOverlap(folders, other.folders) } : null,
      });
    }
  }
  const behind = longestBehind(after);
  const ranked = items
    .map((item) => ({ ...item, behind: behind(`${item.change} ${item.task}`) }))
    .sort((a, b) => b.behind - a.behind || a.rank - b.rank)
    .map((item, rank) => ({ ...item, rank }));
  return { project, items: ranked, persons, refused, warned };
}

/**
 * The length of the longest chain of open tasks behind each task: the critical chain first.
 * `after` holds only open tasks of changes that are not refused, tasks for a person included; a
 * cycle, which the work file reader refuses, counts nothing twice.
 * @param {Map<string, string[]>} after
 * @returns {(task: string) => number}
 */
function longestBehind(after) {
  const known = new Map();
  const of = (task, seen) => {
    if (known.has(task)) return known.get(task);
    if (seen.has(task)) return 0;
    seen.add(task);
    const length = Math.max(0, ...(after.get(task) ?? []).map((next) => 1 + of(next, seen)));
    seen.delete(task);
    known.set(task, length);
    return length;
  };
  return (task) => of(task, new Set());
}

const numbers = (task) => task.split('.').map(Number);
function byNumber(a, b) {
  const [x, y] = [numbers(a.task), numbers(b.task)];
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) if ((x[i] ?? -1) !== (y[i] ?? -1)) return (x[i] ?? -1) - (y[i] ?? -1);
  return 0;
}

/** The key of `owners` a task belongs to (`3.1` before `3`), or null. Keys are the independent lines of work. */
function ownerKey(owners, task) {
  const two = task.split('.').slice(0, 2).join('.');
  return Object.hasOwn(owners, two) ? two : Object.hasOwn(owners, task.split('.')[0]) ? task.split('.')[0] : null;
}

/**
 * The task lines of a change that touch (no line between them) while their groups can run
 * together: two owned groups whose folders do not overlap. Their ticks, merged from two
 * branches, would conflict. Same input, same output.
 * @param {{ work: object, tasks: Record<string, string | null> }} input
 * @returns {{ change: string, line: number, task: string, next: string }[]} line: of the first, from 1
 */
export function touchingTicks({ work, tasks }) {
  const out = [];
  for (const { change } of work.run) {
    const owners = work.owners[change];
    if (!owners || tasks[change] == null) continue;
    let before = null;
    String(tasks[change]).split(/\r?\n/).forEach((line, i) => {
      const [, , rest] = line.match(CHECKBOX) ?? [];
      const [, task] = rest?.match(NUMBERED) ?? [];
      const now = task && TASK.test(task) ? { task, key: ownerKey(owners, task), at: i + 1 } : null;
      if (now && before && before.at === i && now.key !== null && before.key !== null && now.key !== before.key && foldersOverlap(owners[now.key], owners[before.key]) === null) {
        out.push({ change, line: before.at, task: before.task, next: now.task });
      }
      before = now;
    });
  }
  return out;
}

/**
 * The first folder two lists of owned folders share, or null. A folder holds what is below it:
 * `packages/db` and `packages/db/migrations` overlap. Used by placement within one tick. 2.4.
 * @param {string[]} a
 * @param {string[]} b
 * @returns {string | null}
 */
export function foldersOverlap(a, b) {
  for (const one of a.map(sameFolder)) {
    for (const other of b.map(sameFolder)) {
      if (holds(one, other)) return other.length > one.length ? other : one;
      if (holds(other, one)) return one;
    }
  }
  return null;
}

/** Whether `outer` is `inner` or a folder above it. Both in `sameFolder` form. */
const holds = (outer, inner) => outer === '.' || outer === inner || inner.startsWith(`${outer}/`);
