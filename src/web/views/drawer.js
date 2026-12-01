import { h } from '../lib/h.js';

/** The frame of what is open. `steps`: show previous and next. */
export function drawer({ id, title, above, steps, body, act }) {
  return [
    h('div', { class: 'drawer-head' },
      h('div', { class: 'drawer-title' }, above ? h('p', { class: 'soft' }, above) : null, h('h2', { id: 'drawer-title', tabindex: -1 }, title)),
      h('div', { class: 'drawer-tools' },
        steps ? [h('button', { class: 'icon', 'aria-label': 'Previous agent', title: 'Previous agent (left arrow)', onclick: () => act.step(-1) }, '‹'),
          h('button', { class: 'icon', 'aria-label': 'Next agent', title: 'Next agent (right arrow)', onclick: () => act.step(1) }, '›')] : null,
        h('button', { class: 'icon', 'aria-label': 'Close', title: 'Close (Esc)', onclick: () => act.close() }, '×'))),
    h('div', { class: 'drawer-scroll', key: id }, body),
  ];
}
