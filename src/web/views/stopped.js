import { h } from '../lib/h.js';
import { span } from '../model/time.js';
import { stoppedWhy } from '../model/words.js';

const FIRST = 5;

/** Agents whose last attempt did not finish. Nothing at all when there is none. */
export function stoppedList({ stopped, now, expanded, act }) {
  if (!stopped.length) return null;
  const all = expanded.has('stopped');
  const shown = all ? stopped : stopped.slice(0, FIRST);
  return h('section', { class: 'stopped' },
    h('h2', null, `Stopped, not resumed (${stopped.length})`),
    h('ul', { class: 'rows' }, shown.map((b) => h('li', { key: b.id },
      h('button', { class: 'row', onclick: (e) => act.select(b.agentId, b.id, e) },
        h('span', { class: 'row-lane' }, b.run ?? b.lane ?? ''),
        h('span', { class: 'row-name' }, h('i', { class: `dot ${b.look}` }), h('b', null, b.label)),
        h('span', { class: 'row-doing' }, stoppedWhy(b.attempt)),
        h('span', { class: 'row-time' }, `${span(now - b.to)} ago`))))),
    stopped.length > FIRST ? h('button', { class: 'link all', 'aria-expanded': String(all), onclick: () => act.expand('stopped') }, all ? 'Show less' : `Show all (${stopped.length})`) : null);
}
