// What happened at one moment across lanes: interruptions and commits.

import { h } from '../lib/h.js';
import { word } from '../model/words.js';
import { when } from '../model/time.js';

/** The marks of a point of the axis, in the drawer. */
export function markView({ marks, board, now, act }) {
  const bars = new Map(board.bars.map((b) => [b.id, b]));
  return h('div', { class: 'drawer-body' }, h('ul', { class: 'rows' }, marks.map((m) => h('li', { class: 'task', key: m.id },
    h('span', { class: 'soft' }, when(m.at, now)),
    h('span', null, m.text),
    m.ids.map((id) => bars.get(id)).filter(Boolean).map((b) => barLink(b, act))))));
}

export const barLink = (b, act) => h('button', { class: 'link', key: b.id, onclick: (e) => act.select(b.agentId, b.id, e) },
  h('i', { class: `dot ${b.look}` }), [b.label, b.lane ?? b.run, word(b.look)].filter(Boolean).join(', '));

export const markTitle = (marks) => (marks.some((m) => m.kind === 'cut') ? 'Interruption' : marks.length === 1 ? '1 commit' : `${marks.length} commits`);
