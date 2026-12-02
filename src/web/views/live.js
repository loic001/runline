import { h } from '../lib/h.js';
import { span } from '../model/time.js';
import { crewWords } from '../model/words.js';
import { emptyList, shortList } from './gaps.js';
import { machineChip } from './machines.js';

export function liveList({ live, crew, now, status, pending, failed, act, many = false }) {
  const reading = status === 'live' || status === 'opening';
  const gaps = reading ? { pending, failed } : {};
  return h('section', { class: 'live' },
    h('h2', null, crewWords(crew) || 'Live'),
    live.length ? h('ul', { class: 'rows' }, live.map((b) => h('li', { key: b.id },
      h('button', { class: 'row', onclick: (e) => act.select(b.agentId, b.id, e) },
        h('span', { class: 'row-lane' }, machineChip(b.machine, many), b.lane ?? b.run ?? ''),
        h('span', { class: 'row-name' }, h('i', { class: `dot ${b.look}` }), h('b', null, b.label)),
        h('span', { class: 'row-doing' }, b.attempt.doing?.replace('\n', ': ') ?? ''),
        h('span', { class: `row-time ${b.look}` }, `${span(now - b.from)}, ${sign(b, now)}`)))))
      : emptyList({ ...gaps, nothing: status === 'opening' ? 'Reading.' : reading ? 'No agent at work.' : 'What agents do now is not known: the reading stopped.' }),
    live.length ? shortList(gaps) : null);
}

const sign = (b, now) => {
  const ago = span(now - (b.attempt.lastSignAt ?? b.from));
  return b.look === 'quiet' ? `no sign for ${ago}` : `last sign ${ago} ago`;
};
