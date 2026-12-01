import { h } from '../lib/h.js';
import { span } from '../model/time.js';

export function liveList({ live, now, status, act }) {
  const title = live.length ? `${live.length} ${live.length === 1 ? 'agent' : 'agents'} live` : 'Live';
  const nobody = status === 'live' ? 'No agent at work.' : 'What agents do now is not known: the reading stopped.';
  return h('section', { class: 'live' },
    h('h2', null, title),
    live.length ? h('ul', { class: 'rows' }, live.map((b) => h('li', { key: b.id },
      h('button', { class: 'row', onclick: (e) => act.select(b.agentId, b.id, e) },
        h('span', { class: 'row-lane' }, b.lane ?? b.run ?? ''),
        h('span', { class: 'row-name' }, h('i', { class: `dot ${b.look}` }), h('b', null, b.label)),
        h('span', { class: 'row-doing' }, b.attempt.doing ?? ''),
        h('span', { class: `row-time ${b.look}` }, `${span(now - b.from)}, ${sign(b, now)}`)))))
      : h('p', { class: 'none' }, status === 'opening' ? 'Reading.' : nobody));
}

const sign = (b, now) => {
  const ago = span(now - (b.attempt.lastSignAt ?? b.from));
  return b.look === 'quiet' ? `no sign for ${ago}` : `last sign ${ago} ago`;
};
