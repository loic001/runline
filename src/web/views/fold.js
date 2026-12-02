import { h } from '../lib/h.js';

/**
 * A section that opens on demand; what is open is kept in the address. `body()` is made
 * only when open. `count`: said after the title; `note`: a few words beside it.
 */
export function fold({ key, title, count = null, note = null, open, act, body }) {
  const id = `fold-${key}`;
  return h('section', { class: `fold ${key}${open ? ' open' : ''}`, key: `fold ${key}`, 'aria-labelledby': `${id}-title` },
    h('h2', { class: 'fold-head', id: `${id}-title` },
      h('button', { class: 'fold-button', 'aria-expanded': String(open), 'aria-controls': id, onclick: () => act.fold(key) },
        h('i', { class: 'fold-mark', 'aria-hidden': 'true' }), title, count === null ? null : h('span', { class: 'count' }, String(count))),
      note ? h('span', { class: 'soft fold-note' }, note) : null),
    h('div', { id, class: 'fold-body', hidden: !open }, open ? body() : null));
}
