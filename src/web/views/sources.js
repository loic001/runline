import { h } from '../lib/h.js';

const KEYS = [['/', 'search'], ['f', 'follow now'], ['1 2 3', '30 min, 2 h, all'], ['+ -', 'zoom'], ['arrows', 'move between agents'], ['Enter', 'open'], ['Esc', 'close'], ['m', 'next machine']];

export function foot({ notes, worktrees }) {
  return h('footer', { class: 'foot' },
    h('section', { id: 'sources' }, h('h2', null, 'Sources'),
      h('ul', { class: 'sources' }, notes.map((n) => h('li', { key: n.id, class: n.tone }, h('b', null, n.label), ` ${n.text}`)))),
    worktrees.length ? h('section', null, h('details', null, h('summary', null, `Folders (${worktrees.length})`),
      h('ul', { class: 'sources' }, worktrees.map((w) => h('li', { key: w.id }, w.title))))) : null,
    h('section', { class: 'keys' }, h('h2', null, 'Keys'),
      h('p', null, KEYS.map(([key, what]) => h('span', { class: 'key' }, h('kbd', null, key), ` ${what}`)))));
}
