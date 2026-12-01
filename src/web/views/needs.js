import { h } from '../lib/h.js';
import { span } from '../model/time.js';
import { emptyList, shortList } from './gaps.js';

const FIRST = 2; // lines read without a click

export function needsList({ needs, now, pending, failed, act }) {
  return h('section', { class: 'needs' },
    h('h2', null, needs.length ? `Waits for you (${needs.length})` : 'Waits for you'),
    needs.length ? h('ul', { class: 'rows' }, needs.map((n) => h('li', { class: 'need', key: n.id },
      question(n),
      h('p', { class: 'need-meta' },
        n.agent ? h('button', { class: 'link', onclick: (e) => act.select(n.agent.id, null, e) }, n.agent.label) : null,
        n.since === null ? null : h('span', null, `for ${span(now - n.since)}`)))))
      : emptyList({ pending, failed, nothing: 'Nothing.' }),
    needs.length ? shortList({ pending, failed }) : null);
}

function question({ title, detail }) {
  const lines = detail?.split('\n') ?? [];
  const begin = lines.slice(0, FIRST);
  const said = [h('span', { class: 'need-title' }, title), begin.length ? h('span', { class: 'need-begin' }, begin.join('\n')) : null];
  const rest = lines.slice(FIRST).join('\n');
  return rest || begin.join('').length > 220 ? h('details', null, h('summary', null, said), h('p', { class: 'long' }, rest || detail)) : h('p', null, said);
}
