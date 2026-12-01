import { h } from '../lib/h.js';
import { word } from '../model/words.js';

export function planGrid({ plans, act }) {
  if (!plans.length) return null;
  return h('section', { class: 'plans' }, h('h2', null, 'Plans'),
    h('ul', { class: 'plan-grid' }, plans.map((p) => h('li', { key: p.id },
      h('button', { class: 'plan', onclick: (e) => act.selectPlan(p.id, e) },
        h('span', { class: 'plan-name' }, p.title), h('span', { class: 'plan-count' }, `${p.done} of ${p.total}`), track(p))))));
}

const track = ({ done, total }) => h('span', { class: 'track' }, h('i', { style: { width: `${total ? (100 * done) / total : 0}%` } }));

/** One plan in the drawer. */
export function planView({ plan, state, board, act }) {
  const tasks = state.tasks.filter((t) => t.planId === plan.id);
  const workers = Map.groupBy(state.agents.filter((a) => a.taskId), (a) => a.taskId);
  const groups = [['Open', tasks.filter((t) => !t.done)], ['Done', tasks.filter((t) => t.done)]];
  return h('div', { class: 'drawer-body' },
    h('p', null, `${plan.done} of ${plan.total} done`), track(plan),
    groups.map(([title, list]) => (list.length ? h('section', { key: title }, h('h3', null, `${title} (${list.length})`),
      h('ul', { class: 'rows' }, list.map((t) => h('li', { class: 'task', key: t.id },
        h('span', null, t.title),
        where(t),
        (workers.get(t.id) ?? []).map((a) => h('button', { class: 'link', key: a.id, onclick: (e) => act.select(a.id, null, e) },
          h('i', { class: `dot ${board.looks.get(a.id)}` }), `${a.label}, ${word(board.looks.get(a.id))}`)))))) : null)));
}

const names = (list) => (list.length > 3 ? `${list.slice(0, 2).join(', ')} and ${list.length - 2} other folders` : list.join(', '));
const where = ({ done, doneIn, openIn }) => (done && openIn.length
  ? h('span', { class: 'soft' }, `done in ${names(doneIn)}, not yet in ${names(openIn)}`) : null);
