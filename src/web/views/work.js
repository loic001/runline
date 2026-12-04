// The work of a fleet: what is open and what is merged. Read only, nothing here is a control.

import { h } from '../lib/h.js';
import { clock, span } from '../model/time.js';
import { itemWords, testedWords } from '../model/work.js';

const FIRST = 8; // rows of each list

/** What the coordinator says when it is not heard. */
export function coordinatorNote({ work, now }) {
  if (!work || work.answering) return null;
  const last = work.at === null ? 'No status was written yet.' : `Its last status is from ${clock(work.at, true)}, ${span(now - work.at)} ago.`;
  return h('p', { class: 'note bad coordinator-down', role: 'status' }, `The coordinator is not answering. ${last}`);
}

/** What proved an item or a merge, folded: each command with its exit code and time, and its last lines when the status kept them. */
function tested(evidence = []) {
  if (!evidence.length) return null;
  return h('details', { class: 'evidence' }, h('summary', null, testedWords(evidence)),
    h('ul', null, evidence.map((e, i) => h('li', { key: i, class: e.code === 0 ? 'green' : 'red' },
      h('code', null, e.command), ` exit ${e.code ?? '?'}, ${e.ms === null ? 'time not known' : span(e.ms)}`,
      e.tail ? h('pre', null, e.tail) : null))));
}

/** The open items and the newest merges with the stage each is live in. Null when there is nothing to say. `alone`: the note too, when no machine list will say it. */
export function workList({ work, now, alone = false }) {
  if (!work) return null;
  if (!work.answering) return alone ? h('section', { class: 'work down', 'aria-labelledby': 'work-title' }, h('h2', { id: 'work-title' }, 'Work'), coordinatorNote({ work, now })) : null;
  const items = work.items.slice(0, FIRST);
  const merged = work.merged.slice(0, FIRST);
  return h('section', { class: 'work', 'aria-labelledby': 'work-title' },
    h('div', { class: 'section-head' }, h('h2', { id: 'work-title' }, work.items.length ? `Work (${work.items.length} open)` : 'Work')),
    items.length ? h('ul', { class: 'rows work-items' }, items.map((i) => h('li', { key: i.id, class: `work-item ${i.state}` },
      h('span', { class: 'row-name' }, h('b', null, i.title), h('span', { class: 'soft' }, ` ${i.id}`)),
      h('span', { class: 'row-doing' }, itemWords(i)), tested(i.evidence))))
      : h('p', { class: 'none' }, 'No open item.'),
    work.items.length > FIRST ? h('p', { class: 'soft more' }, `and ${work.items.length - FIRST} more`) : null,
    merged.length ? h('section', { class: 'merged' }, h('h3', null, 'Merged'),
      h('ul', { class: 'rows work-merged' }, merged.map((m) => h('li', { key: m.item },
        h('span', { class: 'row-name' }, h('b', null, m.item)),
        h('span', { class: 'row-doing' }, `merged ${clock(m.at)}, ${m.live ? `live in ${m.live}` : 'not live yet'}`), tested(m.evidence))))) : null);
}
