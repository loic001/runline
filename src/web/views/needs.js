import { h } from '../lib/h.js';
import { span } from '../model/time.js';

export function needsList({ needs, now, act }) {
  return h('section', { class: 'needs' },
    h('h2', null, needs.length ? `Waits for you (${needs.length})` : 'Waits for you'),
    needs.length ? h('ul', { class: 'rows' }, needs.map((n) => h('li', { class: 'need', key: n.id },
      n.detail ? h('details', null, h('summary', null, n.title), h('p', { class: 'long' }, n.detail)) : h('p', { class: 'need-title' }, n.title),
      h('p', { class: 'need-meta' },
        n.agent ? h('button', { class: 'link', onclick: (e) => act.select(n.agent.id, null, e) }, n.agent.label) : null,
        n.since === null ? null : h('span', null, `for ${span(now - n.since)}`)))))
      : h('p', { class: 'none' }, 'Nothing.'));
}
