// What stopped, and what is known of a later try. Two agents of the same name are not
// proved to be the same work: this only tells what ran, and merges no state.

import { word } from './words.js';

const BESIDE = 60_000; // one that began this long before the end ran beside it
const OLD = 12 * 3_600_000; // before the last activity
const NO_NAME = 'Agent'; // of who has none

/** The last attempt of an agent, that did not finish. Not what only the page lost sight of. */
const isStopped = ({ resumed, attempt: { state, reason } }) => !resumed && (['cut', 'partial', 'blocked'].includes(state) || reason === 'long-silence');

/** The same bars; those that stopped have `stopped`, and `later` and `again` when something ran after them. */
export function withLater(bars) {
  return bars.map((bar) => (isStopped(bar) ? { ...bar, stopped: true, ...laterOf(bar, bars) } : bar));
}

function laterOf(bar, bars) {
  const after = bars.filter((b) => b.agentId !== bar.agentId && b.from > bar.from && b.from >= bar.to - BESIDE);
  const last = (same) => after.filter(same).reduce((a, b) => (a && a.from > b.from ? a : b), null);
  const named = (b) => bar.label !== NO_NAME && b.label === bar.label;
  const task = last((b) => bar.agent.taskId && b.agent.taskId === bar.agent.taskId);
  if (task) return { later: `same task ran later: ${word(task.look)}`, again: true };
  const run = last((b) => named(b) && bar.runId && b.runId === bar.runId);
  if (run) return { later: `same name ran later: ${word(run.look)}`, again: true };
  const other = last(named);
  return { later: other ? `same name ran later in ${other.run ?? 'another run'}: ${word(other.look)}` : null, again: false };
}

/** `open`: no later try found, the latest first; `again`: with one; `older`: of long before. */
export function stoppedGroups(bars) {
  const end = (b) => b.tail ?? b.to;
  const last = bars.reduce((most, b) => Math.max(most, end(b)), 0);
  const groups = { open: [], again: [], older: [] };
  for (const b of bars.filter((x) => x.stopped).sort((a, c) => c.to - a.to)) groups[b.again ? 'again' : last - end(b) > OLD ? 'older' : 'open'].push(b);
  return groups;
}

/** In words; nothing for who did not stop. */
export const laterWords = ({ stopped, later }) => (stopped ? `${later ?? 'no later try found'}.`.replace(/^./, (c) => c.toUpperCase()) : null);
