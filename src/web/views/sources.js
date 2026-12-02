import { h } from '../lib/h.js';

const KEYS = [['/', 'search'], ['f', 'follow now'], ['1 2 3', '30 min, 2 h, all'], ['+ -', 'zoom'], ['arrows', 'move between agents'], ['Enter', 'open'], ['Esc', 'close'], ['m', 'next machine']];

const item = (n) => h('li', { key: n.id, class: n.tone }, h('b', null, n.label), ` ${n.text}`);

/** What cannot be read, or not all of it, is shown; the sources read well fold. */
function sourceList(notes) {
  const off = notes.filter((n) => n.tone === 'bad' || n.tone === 'part');
  const fine = notes.filter((n) => n.tone !== 'bad' && n.tone !== 'part');
  return [
    off.length ? h('ul', { class: 'sources', key: 'off' }, off.map(item)) : h('p', { key: 'all', class: 'soft' }, notes.length ? 'All read.' : 'None yet.'),
    fine.length ? h('details', { key: 'fine' }, h('summary', null, `${fine.length} more ${fine.length === 1 ? 'source' : 'sources'}`), h('ul', { class: 'sources' }, fine.map(item))) : null,
  ];
}

export function foot({ notes, worktrees }) {
  return h('footer', { class: 'foot' },
    h('section', { id: 'sources', tabindex: '-1' }, h('h2', null, 'Sources'), sourceList(notes)),
    worktrees.length ? h('section', null, h('details', null, h('summary', null, `Folders (${worktrees.length})`),
      h('ul', { class: 'sources' }, worktrees.map((w) => h('li', { key: w.id }, w.title))))) : null,
    h('section', { class: 'keys' }, h('h2', null, 'Keys'),
      h('p', null, KEYS.map(([key, what]) => h('span', { class: 'key' }, h('kbd', null, key), ` ${what}`)))));
}
